/**
 * How an approval travels between browsers without a server: the organizer
 * sends a request link, the holder sends back a signed approval.
 */
import { xdr } from "@stellar/stellar-sdk";
import type { Rotation } from "./board.ts";
import { decodeEntry, encodeEntry } from "./approval.ts";

export interface Request {
  board: number;
  round: number;
  rotation: Rotation;
}

export const requestFragment = ({ board, round, rotation }: Request) =>
  `#approve=${board}.${round}.${rotation}`;

export function parseRequest(text: string): Request | null {
  const match = /^(\d+)\.(\d+)\.([12])$/.exec(text);
  if (!match) return null;
  const [, board, round, rotation] = match.map(Number);
  return { board: board!, round: round!, rotation: rotation as Rotation };
}

const urlSafe = (base64: string) =>
  base64.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

const standard = (text: string) => {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  return base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
};

/** A signed approval as text that survives a URL, a chat message or a file. */
export const approvalCode = (entry: xdr.SorobanAuthorizationEntry) =>
  urlSafe(encodeEntry(entry));

/** Reads an approval code, or a link that ends in one. */
export function readApprovalCode(text: string): xdr.SorobanAuthorizationEntry {
  const code = text.trim().split("#add=").pop()!.replace(/\s+/g, "");
  try {
    return decodeEntry(standard(code));
  } catch {
    throw new Error("That is not an approval code or link");
  }
}
