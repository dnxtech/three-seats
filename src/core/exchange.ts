/** The two things the app does on chain: open a board and exchange it. */
import {
  Address,
  nativeToScVal,
  Operation,
  scValToNative,
  xdr,
  type Keypair,
  type Transaction,
} from "@stellar/stellar-sdk";
import type { Booking } from "./board.ts";
import type { Chain, Sent } from "./chain.ts";

const strings = (values: string[]) =>
  xdr.ScVal.scvVec(values.map((value) => nativeToScVal(value, { type: "string" })));

export async function openBoard(
  chain: Chain,
  contractId: string,
  feePayer: Keypair,
  bookings: Booking[],
): Promise<Sent & { board: number }> {
  const sent = await chain.send(
    feePayer,
    Operation.invokeContractFunction({
      contract: contractId,
      function: "open",
      args: [
        strings(bookings.map((b) => b.group)),
        strings(bookings.map((b) => b.slot)),
        xdr.ScVal.scvVec(bookings.map((b) => Address.fromString(b.holder).toScVal())),
      ],
    }),
  );
  return { ...sent, board: Number(scValToNative(sent.returnValue!)) };
}

export interface SwapRequest {
  board: number;
  round: number;
  takes: string[];
  /** The holders' signed approvals. The fee payer adds no authority. */
  approvals: xdr.SorobanAuthorizationEntry[];
}

export function swapOperation(contractId: string, request: SwapRequest) {
  const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
  return Operation.invokeContractFunction({
    contract: contractId,
    function: "swap",
    args: [u32(request.board), u32(request.round), strings(request.takes)],
    auth: request.approvals,
  });
}

/**
 * Simulates the exchange with the approvals enforced. Throws, without sending
 * anything, if the contract or any approval would refuse it.
 */
export async function prepareSwap(
  chain: Chain,
  contractId: string,
  feePayer: Keypair,
  request: SwapRequest,
): Promise<Transaction> {
  // With no approvals attached, simulation would assume them; never allow that.
  if (request.approvals.length === 0) {
    throw new Error("Missing approval: no holder has approved this exchange");
  }
  return chain.prepare(feePayer.publicKey(), swapOperation(contractId, request));
}
