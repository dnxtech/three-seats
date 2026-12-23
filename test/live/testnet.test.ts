/**
 * Against public Testnet and the recorded deployment: the exchange recorded at
 * deployment still verifies, and a fresh one with a passkey holder works.
 *
 * RECORD=1 also rewrites test/fixtures/exchanges.json for the offline tests.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Keypair, xdr } from "@stellar/stellar-sdk";
import {
  APPROVAL_LEDGERS,
  signApproval,
  unsignedApproval,
} from "../../src/core/approval.ts";
import { takesFor } from "../../src/core/board.ts";
import { Chain } from "../../src/core/chain.ts";
import { deployment } from "../../src/core/deployment.ts";
import { openBoard, prepareSwap } from "../../src/core/exchange.ts";
import { fetchPasskey, verifyExchange } from "../../src/core/verify.ts";
import { softwarePasskey } from "../software-passkey.ts";

const chain = new Chain(deployment);
const { contractId, networkPassphrase } = deployment;

/** What an offline test needs to check this exchange again. */
async function evidence(hash: string) {
  const response = await fetch(`${deployment.horizonUrl}/transactions/${hash}`);
  const transaction = (await response.json()) as { envelope_xdr: string };
  const result = await verifyExchange(chain, deployment, hash);
  const passkeys = [];
  for (const seat of result.seats.filter((s) => s.signedWith === "passkey")) {
    const account = await fetchPasskey(chain, seat.holder);
    passkeys.push({
      address: seat.holder,
      wasmHash: account.wasmHash,
      publicKey: Buffer.from(account.publicKey).toString("hex"),
    });
  }
  return {
    envelopeXdr: transaction.envelope_xdr,
    before: await chain.board(contractId, result.board, result.round),
    after: await chain.board(contractId, result.board, result.round + 1),
    passkeys,
  };
}

const record: Record<string, unknown> = {};

test("the exchange recorded at deployment verifies, and its refusals do not", async () => {
  const proof = deployment.proof!;
  const result = await verifyExchange(chain, deployment, proof.swapTx);
  assert.equal(result.seats.length, 3);
  for (const hash of [proof.missingApprovalTx, proof.wrongSlotTx]) {
    await assert.rejects(verifyExchange(chain, deployment, hash), /failed/);
  }
  const board = await chain.board(contractId, proof.board, 0);
  assert.equal(board.round, 0);
  record.keys = await evidence(proof.swapTx);
});

test("a passkey account and two ordinary keys exchange a fresh board", async () => {
  const payer = Keypair.random();
  const keys = [Keypair.random(), Keypair.random()];
  for (const key of [payer, ...keys]) await chain.ensureFunded(key.publicKey());
  const passkey = softwarePasskey();
  const account = await chain.create(payer, deployment.passkeyWasmHash, [
    xdr.ScVal.scvBytes(passkey.point as never),
  ]);
  const holders = [keys[0]!.publicKey(), account.contractId, keys[1]!.publicKey()];
  const bookings = holders.map((holder, i) => ({
    group: `Group ${i + 1}`,
    holder,
    slot: `Slot ${i + 1}`,
  }));
  const { board } = await openBoard(chain, contractId, payer, bookings);

  const takes = takesFor({ round: 0, bookings }, 2);
  const expires = (await chain.latestLedger()) + APPROVAL_LEDGERS;
  const signers = [keys[0]!, passkey.signer(account.contractId), keys[1]!];
  const approvals = await Promise.all(
    holders.map((holder, i) =>
      signApproval(
        unsignedApproval(
          contractId,
          holder,
          { board, round: 0, give: bookings[i]!.slot, take: takes[i]! },
          expires,
        ),
        signers[i]!,
        networkPassphrase,
      ),
    ),
  );
  const request = { board, round: 0, takes, approvals };
  await assert.rejects(
    prepareSwap(chain, contractId, payer, { ...request, approvals: [] }),
    /Error\(Auth/,
  );
  const transaction = await prepareSwap(chain, contractId, payer, request);
  const { hash } = await chain.submit(transaction, payer);

  const result = await verifyExchange(chain, deployment, hash);
  assert.deepEqual(
    result.seats.map((seat) => [seat.took, seat.signedWith]),
    [
      ["Slot 3", "key"],
      ["Slot 1", "passkey"],
      ["Slot 2", "key"],
    ],
  );
  record.passkey = await evidence(hash);

  if (process.env.RECORD) {
    const file = new URL("../fixtures/exchanges.json", import.meta.url);
    const { contractId, passkeyWasmHash } = deployment;
    writeFileSync(
      fileURLToPath(file),
      `${JSON.stringify({ contractId, passkeyWasmHash, networkPassphrase, ...record }, null, 2)}\n`,
    );
  }
});
