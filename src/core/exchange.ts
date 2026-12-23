/** The two things the app does on chain: open a board and exchange it. */
import {
  Address,
  nativeToScVal,
  Operation,
  xdr,
  type Keypair,
  type Transaction,
} from "@stellar/stellar-sdk";
import type { Booking } from "./board.ts";
import type { Chain, Sent } from "./chain.ts";

const strings = (values: string[]) =>
  xdr.ScVal.scvVec(values.map((value) => nativeToScVal(value, { type: "string" })));

/** A random board number, so simultaneous bookings do not collide. */
export const newBoardNumber = () =>
  100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000);

export async function openBoard(
  chain: Chain,
  contractId: string,
  feePayer: Keypair,
  bookings: Booking[],
): Promise<Sent & { board: number }> {
  const board = newBoardNumber();
  const sent = await chain.send(
    feePayer,
    Operation.invokeContractFunction({
      contract: contractId,
      function: "open",
      args: [
        nativeToScVal(board, { type: "u32" }),
        strings(bookings.map((b) => b.group)),
        strings(bookings.map((b) => b.slot)),
        xdr.ScVal.scvVec(bookings.map((b) => Address.fromString(b.holder).toScVal())),
      ],
    }),
  );
  return { ...sent, board };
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
  // "enforce" matters: by default, with no approvals attached, simulation
  // would assume them.
  return chain.prepare(
    feePayer.publicKey(),
    swapOperation(contractId, request),
    undefined,
    "enforce",
  );
}
