/**
 * Checks a finished exchange without trusting the app that ran it.
 *
 * The evidence is the confirmed transaction from Horizon, the bookings before
 * and after it from the contract, and the holders' own keys. A success status,
 * an event or the fee payer's signature alone proves nothing here.
 */
import {
  Address,
  FeeBumpTransaction,
  Keypair,
  scValToNative,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { approvalPayload, readApproval, signatureOf, type Approval } from "./approval.ts";
import { SEATS, type Board } from "./board.ts";
import type { Chain } from "./chain.ts";
import type { Deployment } from "./config.ts";
import { assertionFromScVal, verifyAssertion } from "./passkey.ts";

/** What the chain says about a passkey account. */
export interface PasskeyAccount {
  wasmHash: string;
  publicKey: Uint8Array;
}

export interface Evidence {
  deployment: Pick<Deployment, "contractId" | "passkeyWasmHash" | "networkPassphrase">;
  successful: boolean;
  envelopeXdr: string;
  /** The board's bookings at the round the exchange started from. */
  before: Board;
  /** The bookings one round later. */
  after: Board;
  passkeys: Map<string, PasskeyAccount>;
}

export interface VerifiedSeat {
  group: string;
  holder: string;
  gave: string;
  took: string;
  signedWith: "key" | "passkey";
}

export interface Invocation {
  board: number;
  round: number;
  takes: string[];
  auth: xdr.SorobanAuthorizationEntry[];
}

function fail(reason: string): never {
  throw new Error(`Not verified: ${reason}`);
}

/** The `swap` call inside a transaction envelope. */
export function readInvocation(
  envelopeXdr: string,
  contractId: string,
  networkPassphrase: string,
): Invocation {
  let transaction = TransactionBuilder.fromXdr(envelopeXdr, networkPassphrase);
  if (transaction instanceof FeeBumpTransaction) {
    transaction = transaction.innerTransaction;
  }
  const operations = transaction.toEnvelope();
  if (operations.type !== "envelopeTypeTx") fail("unsupported transaction type");
  const [operation, ...others] = operations.v1.tx.operations;
  if (!operation || others.length || operation.body.type !== "invokeHostFunction") {
    fail("the transaction is not a single contract call");
  }
  const { hostFunction, auth } = operation.body.invokeHostFunctionOp;
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") {
    fail("the transaction does not call a contract");
  }
  const { contractAddress, functionName, args } = hostFunction.invokeContract;
  if (Address.fromScAddress(contractAddress).toString() !== contractId) {
    fail("the transaction calls another contract");
  }
  if (functionName.toString() !== "swap" || args.length !== 3) {
    fail("the transaction is not an exchange");
  }
  const [board, round, takes] = args.map((arg) => scValToNative(arg));
  return { board, round, takes, auth } as Invocation;
}

/** Holders in the envelope that are contracts, so their keys can be fetched. */
export const contractHolders = (auth: xdr.SorobanAuthorizationEntry[]) =>
  auth
    .map((entry) => readApproval(entry).holder)
    .filter((holder) => StrKey.isValidContract(holder));

/** Checks that the holder itself signed the entry. Returns how. */
export async function checkSignature(
  entry: xdr.SorobanAuthorizationEntry,
  holder: string,
  evidence: Pick<Evidence, "deployment" | "passkeys">,
): Promise<"key" | "passkey"> {
  const { networkPassphrase, passkeyWasmHash } = evidence.deployment;
  const payload = approvalPayload(entry, networkPassphrase);
  const signature = signatureOf(entry);

  if (StrKey.isValidContract(holder)) {
    const account = evidence.passkeys.get(holder);
    if (account?.wasmHash !== passkeyWasmHash) {
      fail(`${holder} is not a passkey account of this project`);
    }
    const assertion = assertionFromScVal(signature);
    if (!(await verifyAssertion(account.publicKey, payload, assertion))) {
      fail(`the passkey signature for ${holder} does not match its approval`);
    }
    return "passkey";
  }

  const [signed] = scValToNative(signature) as {
    public_key: Uint8Array;
    signature: Uint8Array;
  }[];
  const byHolder =
    signed &&
    StrKey.encodeEd25519PublicKey(signed.public_key as never) === holder &&
    Keypair.fromPublicKey(holder).verify(payload as never, signed.signature as never);
  if (!byHolder) fail(`the signature for ${holder} does not match its approval`);
  return "key";
}

/**
 * Matches each booked holder's signed authorization to the slot that holder
 * had before and has now. Returns the three matches or throws.
 */
export async function checkExchange(evidence: Evidence): Promise<VerifiedSeat[]> {
  const { deployment, before, after, successful } = evidence;
  if (!successful) fail("the transaction failed, so nothing was exchanged");
  const call = readInvocation(
    evidence.envelopeXdr,
    deployment.contractId,
    deployment.networkPassphrase,
  );
  if (before.round !== call.round || after.round !== call.round + 1) {
    fail("the bookings supplied are not those around this exchange");
  }
  if (call.auth.length !== SEATS) {
    fail(`expected ${SEATS} holder approvals, found ${call.auth.length}`);
  }
  const approvals = new Map<string, [Approval, xdr.SorobanAuthorizationEntry]>();
  for (const entry of call.auth) {
    const approval = readApproval(entry, deployment.contractId);
    approvals.set(approval.holder, [approval, entry]);
  }

  const slots = new Set(before.bookings.map((booking) => booking.slot));
  const seats: VerifiedSeat[] = [];
  for (const [i, booking] of before.bookings.entries()) {
    const now = after.bookings[i]!;
    const found = approvals.get(booking.holder);
    if (!found) fail(`${booking.group} did not approve`);
    const [approval, entry] = found;

    if (now.holder !== booking.holder || now.group !== booking.group) {
      fail(`the holder of ${booking.group}'s booking changed`);
    }
    if (approval.board !== call.board || approval.round !== call.round) {
      fail(`${booking.group} approved another board or round`);
    }
    if (approval.give !== booking.slot || approval.take !== now.slot) {
      fail(
        `${booking.group} approved giving ${approval.give} for ${approval.take}, ` +
          `but went from ${booking.slot} to ${now.slot}`,
      );
    }
    if (now.slot === booking.slot || !slots.delete(now.slot)) {
      fail("the new bookings are not an exchange of the old ones");
    }
    if (call.takes[i] !== now.slot) fail("the call does not match the new bookings");

    seats.push({
      group: booking.group,
      holder: booking.holder,
      gave: booking.slot,
      took: now.slot,
      signedWith: await checkSignature(entry, booking.holder, evidence),
    });
  }
  return seats;
}

export interface Verification {
  hash: string;
  ledger: number;
  closedAt: string;
  board: number;
  round: number;
  seats: VerifiedSeat[];
  /** The board as it is now; later exchanges may have moved it on. */
  current: Board;
}

interface HorizonTransaction {
  successful: boolean;
  envelope_xdr: string;
  ledger: number;
  created_at: string;
}

async function fetchTransaction(
  horizonUrl: string,
  hash: string,
): Promise<HorizonTransaction> {
  if (!/^[0-9a-f]{64}$/.test(hash)) {
    throw new Error("A transaction hash is 64 hexadecimal characters");
  }
  let response = await fetch(`${horizonUrl}/transactions/${hash}`);
  // Horizon can lag the ledger by a few seconds.
  for (let tries = 0; response.status === 404 && tries < 5; tries++) {
    await new Promise((done) => setTimeout(done, 2000));
    response = await fetch(`${horizonUrl}/transactions/${hash}`);
  }
  if (response.status === 404) {
    throw new Error("Horizon has no such transaction on Testnet");
  }
  if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
  return (await response.json()) as HorizonTransaction;
}

export async function fetchPasskey(chain: Chain, id: string): Promise<PasskeyAccount> {
  const instance = await chain.server.getContractInstance(id);
  if (instance.executable.type !== "contractExecutableWasm") {
    fail(`${id} is not an ordinary contract account`);
  }
  const wasmHash = Array.from(instance.executable.wasmHash.value, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const publicKey = scValToNative(await chain.read(id, "public_key")) as Uint8Array;
  return { wasmHash, publicKey: new Uint8Array(publicKey) };
}

/** Gathers the evidence for a transaction and checks it. */
export async function verifyExchange(
  chain: Chain,
  deployment: Deployment,
  hash: string,
): Promise<Verification> {
  const transaction = await fetchTransaction(chain.network.horizonUrl, hash);
  if (!transaction.successful) fail("the transaction failed, so nothing was exchanged");
  const { contractId } = deployment;
  const call = readInvocation(
    transaction.envelope_xdr,
    contractId,
    deployment.networkPassphrase,
  );
  const [before, after, current] = await Promise.all([
    chain.board(contractId, call.board, call.round),
    chain.board(contractId, call.board, call.round + 1),
    chain.board(contractId, call.board),
  ]);
  const passkeys = new Map<string, PasskeyAccount>();
  for (const id of contractHolders(call.auth)) {
    passkeys.set(id, await fetchPasskey(chain, id));
  }
  const seats = await checkExchange({
    deployment,
    successful: transaction.successful,
    envelopeXdr: transaction.envelope_xdr,
    before,
    after,
    passkeys,
  });
  return {
    hash,
    ledger: transaction.ledger,
    closedAt: transaction.created_at,
    board: call.board,
    round: call.round,
    seats,
    current,
  };
}
