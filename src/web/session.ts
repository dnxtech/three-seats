/** The app's actions on chain and with holder keys, shared by the pages. */
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { APPROVAL_LEDGERS, signApproval, unsignedApproval } from "../core/approval.ts";
import { takesFor, type Board, type Booking, type Rotation } from "../core/board.ts";
import { Chain } from "../core/chain.ts";
import { addApproval, matchApproval } from "../core/collect.ts";
import { deployment } from "../core/deployment.ts";
import { openBoard } from "../core/exchange.ts";
import { checkSignature, fetchPasskey } from "../core/verify.ts";
import { createPasskey, passkeySigner } from "./passkey-device.ts";
import * as store from "./store.ts";
import { connectWallet, walletSigner } from "./wallet.ts";

export const chain = new Chain(deployment);
export const { contractId } = deployment;

export async function readyFeePayer() {
  const key = store.feePayer();
  await chain.ensureFunded(key.publicKey());
  return key;
}

/** Books three slots and returns the new board's number. */
export async function book(bookings: Booking[]): Promise<number> {
  const payer = await readyFeePayer();
  // Stellar checks a signature against the account, so each one must exist.
  await Promise.all(
    bookings
      .filter(({ holder }) => StrKey.isValidEd25519PublicKey(holder))
      .map(({ holder }) => chain.ensureFunded(holder)),
  );
  return (await openBoard(chain, contractId, payer, bookings)).board;
}

export async function createPasskeySeat(name: string) {
  const { credentialId, publicKey } = await createPasskey(name);
  const payer = await readyFeePayer();
  const key = xdr.ScVal.scvBytes(publicKey as never);
  const account = await chain.create(payer, deployment.passkeyWasmHash, [key]);
  const seat = { name, credentialId, address: account.contractId };
  store.addPasskey(seat);
  return seat;
}

export type SignerKind = "sample" | "passkey" | "wallet";

export const SIGNER_LABELS: Record<SignerKind, string> = {
  sample: "sample key in this browser",
  passkey: "passkey",
  wallet: "Freighter wallet",
};

/** How this browser can sign for a holder. A wallet is only a guess until used. */
export function signerKind(holder: string): SignerKind | null {
  if (store.sampleKey(holder)) return "sample";
  if (store.passkeys().some((seat) => seat.address === holder)) return "passkey";
  return StrKey.isValidEd25519PublicKey(holder) ? "wallet" : null;
}

/** Asks the holder's key, passkey or wallet to approve one move. */
export async function approve(
  boardId: number,
  board: Board,
  seat: number,
  rotation: Rotation,
): Promise<xdr.SorobanAuthorizationEntry> {
  const { holder, slot } = board.bookings[seat]!;
  const { networkPassphrase } = deployment;
  const move = {
    board: boardId,
    round: board.round,
    give: slot,
    take: takesFor(board, rotation)[seat]!,
  };
  const expires = (await chain.latestLedger()) + APPROVAL_LEDGERS;
  const entry = unsignedApproval(contractId, holder, move, expires);

  const sample = store.sampleKey(holder);
  if (sample) return signApproval(entry, sample, networkPassphrase);
  const passkey = store.passkeys().find((item) => item.address === holder);
  if (passkey) {
    const signer = passkeySigner(passkey.credentialId, holder);
    return signApproval(entry, signer, networkPassphrase);
  }
  const address = await connectWallet();
  if (address !== holder) {
    throw new Error(`Switch the wallet to ${holder}; it offered ${address}`);
  }
  return signApproval(entry, walletSigner(address, networkPassphrase), networkPassphrase);
}

/** Checks an approval (seat, move, expiry, signature) and keeps it. */
export async function collect(
  boardId: number,
  board: Board,
  entry: xdr.SorobanAuthorizationEntry,
) {
  const match = matchApproval(entry, {
    contractId,
    boardId,
    board,
    latestLedger: await chain.latestLedger(),
  });
  const holder = board.bookings[match.seat]!.holder;
  const accounts = new Map();
  if (StrKey.isValidContract(holder)) {
    accounts.set(holder, await fetchPasskey(chain, holder));
  }
  await checkSignature(entry, holder, { deployment, passkeys: accounts });
  const held = addApproval(store.collected(boardId, board.round), match);
  store.saveCollected(boardId, board.round, held);
  store.chooseRotation(boardId, match.rotation);
  return match;
}
