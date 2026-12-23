/**
 * What this browser remembers. Everything here is throwaway Testnet material:
 * the fee payer, sample holder keys, passkey seats and collected approvals.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { decodeEntry, encodeEntry } from "../core/approval.ts";
import type { Rotation } from "../core/board.ts";
import type { Collected } from "../core/collect.ts";
import { deployment } from "../core/deployment.ts";

export interface PasskeySeat {
  name: string;
  /** The passkey account contract. */
  address: string;
  credentialId: string;
}

const PREFIX = `three-seats.${deployment.contractId.slice(0, 8)}.`;

function load<T>(key: string, fallback: T): T {
  const text = localStorage.getItem(PREFIX + key);
  return text ? (JSON.parse(text) as T) : fallback;
}

const save = (key: string, value: unknown) =>
  localStorage.setItem(PREFIX + key, JSON.stringify(value));

/** Pays transaction fees. Its signature approves nothing about bookings. */
export function feePayer(): Keypair {
  let secret = load<string | null>("feePayer", null);
  if (!secret) save("feePayer", (secret = Keypair.random().secret()));
  return Keypair.fromSecret(secret);
}

export function sampleKey(address: string): Keypair | null {
  const secret = load<Record<string, string>>("sampleKeys", {})[address];
  return secret ? Keypair.fromSecret(secret) : null;
}

export function newSampleKey(): Keypair {
  const key = Keypair.random();
  const keys = load<Record<string, string>>("sampleKeys", {});
  save("sampleKeys", { ...keys, [key.publicKey()]: key.secret() });
  return key;
}

export const passkeys = () => load<PasskeySeat[]>("passkeys", []);

export const addPasskey = (seat: PasskeySeat) => save("passkeys", [...passkeys(), seat]);

export const forgetPasskey = (address: string) =>
  save(
    "passkeys",
    passkeys().filter((seat) => seat.address !== address),
  );

const approvalsKey = (board: number, round: number) => `approvals.${board}.${round}`;

export function collected(board: number, round: number): Collected[] {
  return load<(Omit<Collected, "entry"> & { entry: string })[]>(
    approvalsKey(board, round),
    [],
  ).map((item) => ({ ...item, entry: decodeEntry(item.entry) }));
}

export const saveCollected = (board: number, round: number, items: Collected[]) =>
  save(
    approvalsKey(board, round),
    items.map((item) => ({ ...item, entry: encodeEntry(item.entry) })),
  );

export const rotationChoice = (board: number) => load<Rotation>(`rotation.${board}`, 1);

export const chooseRotation = (board: number, rotation: Rotation) =>
  save(`rotation.${board}`, rotation);

export const lastExchange = (board: number) =>
  load<string | null>(`exchange.${board}`, null);

export const rememberExchange = (board: number, hash: string) =>
  save(`exchange.${board}`, hash);
