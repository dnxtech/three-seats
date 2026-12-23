/** A board of three bookings, as the contract stores it. */

export const SEATS = 3;

export interface Booking {
  group: string;
  holder: string;
  slot: string;
}

export interface Board {
  round: number;
  bookings: Booking[];
}

/** 1: each group takes the next group's slot. 2: the one before it. */
export type Rotation = 1 | 2;

/** The slot each booking would take, in booking order. */
export function takesFor(board: Board, rotation: Rotation): string[] {
  return board.bookings.map((_, i) => board.bookings[(i + rotation) % SEATS]!.slot);
}

/** Reads the contract's `Board` value after conversion to plain objects. */
export function parseBoard(value: unknown): Board {
  const board = value as Board;
  if (typeof board?.round !== "number" || board.bookings?.length !== SEATS) {
    throw new Error("The contract did not return a board");
  }
  return {
    round: board.round,
    bookings: board.bookings.map(({ group, holder, slot }) => ({ group, holder, slot })),
  };
}
