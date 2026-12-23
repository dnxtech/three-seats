/** The approvals gathered for one board before it is exchanged. */
import type { xdr } from "@stellar/stellar-sdk";
import { readApproval } from "./approval.ts";
import { SEATS, takesFor, type Board, type Rotation } from "./board.ts";

export interface Collected {
  /** Position of the approving holder among the board's bookings. */
  seat: number;
  rotation: Rotation;
  entry: xdr.SorobanAuthorizationEntry;
}

export interface Context {
  contractId: string;
  boardId: number;
  board: Board;
  latestLedger: number;
}

/**
 * Says which seat an approval fills, or why it cannot be used. It does not
 * check the signature; `checkSignature` does.
 */
export function matchApproval(
  entry: xdr.SorobanAuthorizationEntry,
  context: Context,
): Collected {
  const approval = readApproval(entry, context.contractId);
  const { board } = context;
  if (approval.board !== context.boardId) {
    throw new Error(`This approval is for board ${approval.board}`);
  }
  if (approval.round !== board.round) {
    throw new Error("This approval is for an earlier set of bookings");
  }
  if (approval.expiresAtLedger <= context.latestLedger) {
    throw new Error("This approval has expired; ask for a new one");
  }
  const seat = board.bookings.findIndex((b) => b.holder === approval.holder);
  const booking = board.bookings[seat];
  if (!booking) throw new Error("The signer holds no booking on this board");
  if (approval.give !== booking.slot) {
    throw new Error(`${booking.group} does not hold ${approval.give}`);
  }
  const rotation = ([1, 2] as const).find(
    (r) => takesFor(board, r)[seat] === approval.take,
  );
  if (!rotation) {
    throw new Error(`${approval.take} is not another group's booked slot`);
  }
  return { seat, rotation, entry };
}

/** Adds an approval, refusing one that disagrees with those already held. */
export function addApproval(held: Collected[], next: Collected): Collected[] {
  const others = held.filter((item) => item.seat !== next.seat);
  if (others.some((item) => item.rotation !== next.rotation)) {
    throw new Error(
      "This approval moves the groups the other way round from those already collected",
    );
  }
  return [...others, next].sort((a, b) => a.seat - b.seat);
}

export const isComplete = (held: Collected[]) => held.length === SEATS;
