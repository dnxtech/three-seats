/**
 * Builds both contracts, deploys them to public Testnet, extends their
 * lifetime, runs one complete exchange and records it all in deployment.json
 * and README.md. Run with `npm run deploy`.
 *
 * The deploying key is a throwaway made here and never stored: neither contract
 * has an administrator, so it has no power once they exist.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { Chain } from "../src/core/chain.ts";
import { TESTNET, type Deployment } from "../src/core/config.ts";
import { runProof } from "../src/core/proof.ts";
import { deploymentBlock, replaceBlock } from "./readme-block.ts";

/** About 120 days of 5-second ledgers. */
const KEEP_ALIVE_LEDGERS = 2_073_600;

const root = fileURLToPath(new URL("..", import.meta.url));
const targetDir = process.env.CARGO_TARGET_DIR ?? join(root, "target");
const chain = new Chain(TESTNET);

execFileSync("stellar", ["contract", "build"], { cwd: root, stdio: "inherit" });

const deployer = Keypair.random();
await chain.ensureFunded(deployer.publicKey());

async function upload(name: string) {
  const wasm = readFileSync(join(targetDir, "wasm32v1-none", "release", `${name}.wasm`));
  const sent = await chain.send(deployer, Operation.uploadContractWasm({ wasm }));
  if (sent.returnValue?.type !== "scvBytes") throw new Error("No Wasm hash returned");
  const bytes = sent.returnValue.value.value;
  return { hash: Buffer.from(bytes).toString("hex"), bytes, tx: sent.hash };
}

async function liveUntil(key: xdr.LedgerKey): Promise<number> {
  const { entries } = await chain.server.getLedgerEntries(key);
  const until = entries[0]?.liveUntilLedgerSeq;
  if (until === undefined) throw new Error("Ledger entry not found after deployment");
  return until;
}

const booking = await upload("three_seats");
const passkey = await upload("passkey_account");
const created = await chain.create(deployer, booking.hash);

const codeKey = (bytes: Uint8Array) =>
  xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: new xdr.Hash(bytes as never) }),
  );
const keys = [
  new Contract(created.contractId).getFootprint(),
  codeKey(booking.bytes),
  codeKey(passkey.bytes),
];
const extended = await chain.send(
  deployer,
  Operation.extendFootprintTtl({ extendTo: KEEP_ALIVE_LEDGERS }),
  new SorobanDataBuilder().setReadOnly(keys).build(),
);
const liveUntilLedger = Math.min(...(await Promise.all(keys.map(liveUntil))));
console.log(`Deployed ${created.contractId}, live until ledger ${liveUntilLedger}`);

const deployment: Deployment = {
  network: "testnet",
  ...TESTNET,
  deployedAt: new Date().toISOString(),
  contractId: created.contractId,
  contractWasmHash: booking.hash,
  passkeyWasmHash: passkey.hash,
  uploadTx: booking.tx,
  createTx: created.hash,
  passkeyUploadTx: passkey.tx,
  extendTtlTx: extended.hash,
  liveUntilLedger,
};
deployment.proof = await runProof(chain, deployment, console.log);

writeFileSync(join(root, "deployment.json"), `${JSON.stringify(deployment, null, 2)}\n`);
const readme = join(root, "README.md");
if (existsSync(readme)) {
  writeFileSync(
    readme,
    replaceBlock(readFileSync(readme, "utf8"), deploymentBlock(deployment)),
  );
}
console.log("Wrote deployment.json and the deployment section of README.md");
