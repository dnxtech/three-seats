/**
 * `npm run swap`             runs a fresh exchange on Testnet and checks it.
 * `npm run verify [-- hash]` checks a finished exchange; without a hash, the
 *                            one recorded at deployment.
 */
import { Chain } from "../core/chain.ts";
import { explorerTx } from "../core/config.ts";
import { deployment } from "../core/deployment.ts";
import { runProof } from "../core/proof.ts";
import { verifyExchange, type Verification } from "../core/verify.ts";

const chain = new Chain(deployment);

function report(result: Verification): string {
  return [
    `VERIFIED exchange ${result.hash}`,
    `Ledger ${result.ledger}, ${result.closedAt}, board ${result.board}`,
    ...result.seats.map(
      (seat) =>
        `  ${seat.group}: ${seat.gave} -> ${seat.took}\n` +
        `    signed by ${seat.holder} (${seat.signedWith} signature checked)`,
    ),
    `Board now (round ${result.current.round}): ` +
      result.current.bookings.map((b) => `${b.group} ${b.slot}`).join(", "),
    explorerTx(result.hash),
  ].join("\n");
}

async function main([command, argument]: string[]) {
  if (command === "swap") {
    console.log("Running a fresh exchange on Testnet (about a minute)...");
    const proof = await runProof(chain, deployment, console.log);
    console.log(`\n${report(await verifyExchange(chain, deployment, proof.swapTx))}`);
    return;
  }
  if (command === "verify") {
    const hash = argument ?? deployment.proof?.swapTx;
    if (!hash) throw new Error("Give a transaction hash: npm run verify -- <hash>");
    console.log(report(await verifyExchange(chain, deployment, hash)));
    return;
  }
  throw new Error("Usage: npm run swap | npm run verify [-- <transaction hash>]");
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
