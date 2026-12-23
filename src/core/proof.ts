/**
 * A complete exchange with fresh keys: two refusals that the ledger records,
 * then the real one. Used by `npm run swap` and at deployment.
 */
import { Keypair, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import {
  APPROVAL_LEDGERS,
  readApproval,
  signApproval,
  unsignedApproval,
} from "./approval.ts";
import { takesFor, type Booking } from "./board.ts";
import { Chain, RejectedError } from "./chain.ts";
import type { Deployment, Proof } from "./config.ts";
import { openBoard, prepareSwap, swapOperation, type SwapRequest } from "./exchange.ts";

export const SAMPLE_GROUPS = ["Brass Quintet", "Night Choir", "String Trio"];
export const SAMPLE_SLOTS = ["Tue 18:00", "Tue 19:30", "Tue 21:00"];

/**
 * Sends the exchange with the given approvals even though it must fail, so the
 * refusal is on the ledger. Fees and footprint come from the good transaction.
 */
async function sendDoomed(
  chain: Chain,
  contractId: string,
  feePayer: Keypair,
  good: Transaction,
  request: SwapRequest,
): Promise<string> {
  const envelope = good.toEnvelope();
  if (envelope.type !== "envelopeTypeTx") throw new Error("Unexpected envelope");
  const data = envelope.v1.tx.ext.value;
  const account = await chain.server.getAccount(feePayer.publicKey());
  const transaction = new TransactionBuilder(account, {
    fee: (BigInt(good.fee) - BigInt(data!.resourceFee)).toString(),
    networkPassphrase: chain.network.networkPassphrase,
  })
    .addOperation(swapOperation(contractId, request))
    .setSorobanData(data!)
    .setTimeout(180)
    .build();
  try {
    await chain.submit(transaction, feePayer);
  } catch (error) {
    if (error instanceof RejectedError) return error.hash;
    throw error;
  }
  throw new Error("The network accepted an exchange it should have refused");
}

export async function runProof(
  chain: Chain,
  deployment: Pick<Deployment, "contractId" | "networkPassphrase">,
  log: (line: string) => void = () => {},
): Promise<Proof> {
  const { contractId, networkPassphrase } = deployment;
  const feePayer = Keypair.random();
  await chain.ensureFunded(feePayer.publicKey());
  const holders = SAMPLE_GROUPS.map(() => Keypair.random());
  // Stellar checks a signature against the account, so each holder needs one.
  for (const holder of holders) await chain.ensureFunded(holder.publicKey());
  const bookings: Booking[] = SAMPLE_GROUPS.map((group, i) => ({
    group,
    holder: holders[i]!.publicKey(),
    slot: SAMPLE_SLOTS[i]!,
  }));
  const opened = await openBoard(chain, contractId, feePayer, bookings);
  const { board } = opened;
  log(`Opened board ${board}: ${opened.hash}`);

  const takes = takesFor({ round: 0, bookings }, 1);
  const expires = (await chain.latestLedger()) + APPROVAL_LEDGERS;
  const sign = (i: number, take: string, nonce?: bigint) =>
    signApproval(
      unsignedApproval(
        contractId,
        holders[i]!.publicKey(),
        { board, round: 0, give: bookings[i]!.slot, take },
        expires,
        nonce,
      ),
      holders[i]!,
      networkPassphrase,
    );
  const approvals = await Promise.all(takes.map((take, i) => sign(i, take, BigInt(i))));
  const request = { board, round: 0, takes, approvals };
  const good = await prepareSwap(chain, contractId, feePayer, request);

  const missingApprovalTx = await sendDoomed(chain, contractId, feePayer, good, {
    ...request,
    approvals: approvals.slice(0, 2),
  });
  log(`Two approvals only, refused: ${missingApprovalTx}`);

  // The third holder signs for the slot they already hold instead.
  const wrong = await sign(2, bookings[2]!.slot, BigInt(2));
  const wrongSlotTx = await sendDoomed(chain, contractId, feePayer, good, {
    ...request,
    approvals: [...approvals.slice(0, 2), wrong],
  });
  log(`Third approval names another slot, refused: ${wrongSlotTx}`);

  const unchanged = await chain.board(contractId, board);
  if (unchanged.round !== 0) throw new Error("A refused exchange changed the board");

  const swap = await prepareSwap(chain, contractId, feePayer, request);
  const { hash: swapTx } = await chain.submit(swap, feePayer);
  log(`Three approvals, exchanged: ${swapTx}`);
  for (const entry of approvals) {
    const { give, take } = readApproval(entry);
    log(`  ${bookings.find((b) => b.slot === give)!.group}: ${give} -> ${take}`);
  }
  return { board, openTx: opened.hash, missingApprovalTx, wrongSlotTx, swapTx };
}
