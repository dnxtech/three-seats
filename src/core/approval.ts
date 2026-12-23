/**
 * One holder's approval: a Soroban authorization entry that lets `swap` move
 * exactly that holder from one slot to another, and nothing else.
 */
import {
  Address,
  authorizeEntry,
  buildAuthorizationEntryPreimage,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
  type Keypair,
  type SigningCallback,
} from "@stellar/stellar-sdk";

/** What one holder agrees to. */
export interface Move {
  board: number;
  round: number;
  give: string;
  take: string;
}

export interface Approval extends Move {
  /** The holder the entry speaks for. */
  holder: string;
  /** Last ledger at which the network will accept it. */
  expiresAtLedger: number;
}

/** About 24 hours of 5-second ledgers. */
export const APPROVAL_LEDGERS = 17_280;

/** The address credentials of an entry; none if the transaction signer stands in. */
function addressCredentials(credentials: xdr.SorobanCredentials) {
  switch (credentials.type) {
    case "sorobanCredentialsAddress":
      return credentials.address;
    case "sorobanCredentialsAddressV2":
      return credentials.addressV2;
    default:
      return null;
  }
}

const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
const text = (value: string) => nativeToScVal(value, { type: "string" });

function invocationFor(contractId: string, move: Move) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(contractId).toScAddress(),
        functionName: "swap",
        args: [u32(move.board), u32(move.round), text(move.give), text(move.take)],
      }),
    ),
    subInvocations: [],
  });
}

function randomNonce(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return new DataView(bytes.buffer).getBigInt64(0);
}

/** The entry a holder is asked to sign. */
export function unsignedApproval(
  contractId: string,
  holder: string,
  move: Move,
  expiresAtLedger: number,
  nonce: bigint = randomNonce(),
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(holder).toScAddress(),
        nonce,
        signatureExpirationLedger: expiresAtLedger,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: invocationFor(contractId, move),
  });
}

/** Signs with a key pair, a wallet or a passkey. */
export function signApproval(
  entry: xdr.SorobanAuthorizationEntry,
  signer: Keypair | SigningCallback,
  networkPassphrase: string,
): Promise<xdr.SorobanAuthorizationEntry> {
  const { expiresAtLedger } = readApproval(entry);
  return authorizeEntry(entry, signer, expiresAtLedger, networkPassphrase);
}

/**
 * Reads what an entry approves. Throws unless it approves exactly one move of a
 * holder on `swap`; pass `contractId` to require that contract too.
 */
export function readApproval(
  entry: xdr.SorobanAuthorizationEntry,
  contractId?: string,
): Approval {
  const credentials = addressCredentials(entry.credentials);
  if (!credentials) {
    throw new Error("Signed by the fee payer's transaction key, not by a holder");
  }
  const { function: call, subInvocations } = entry.rootInvocation;
  if (call.type !== "sorobanAuthorizedFunctionTypeContractFn") {
    throw new Error("Not an approval of a contract call");
  }
  const { contractAddress, functionName, args } = call.contractFn;
  const target = Address.fromScAddress(contractAddress).toString();
  if (contractId && target !== contractId) {
    throw new Error(`Approves a call to another contract, ${target}`);
  }
  const [board, round, give, take, ...rest] = args.map((arg) => scValToNative(arg));
  const wellFormed =
    functionName.toString() === "swap" &&
    subInvocations.length === 0 &&
    typeof board === "number" &&
    typeof round === "number" &&
    typeof give === "string" &&
    typeof take === "string" &&
    rest.length === 0;
  if (!wellFormed) throw new Error("Not an approval to exchange a booking");
  return {
    holder: Address.fromScAddress(credentials.address).toString(),
    expiresAtLedger: credentials.signatureExpirationLedger,
    board,
    round,
    give,
    take,
  };
}

/** The 32 bytes a holder's key or passkey signs. */
export function approvalPayload(
  entry: xdr.SorobanAuthorizationEntry,
  networkPassphrase: string,
): Uint8Array {
  const { expiresAtLedger } = readApproval(entry);
  return hash(
    buildAuthorizationEntryPreimage(entry, expiresAtLedger, networkPassphrase).toXdr(),
  );
}

export function signatureOf(entry: xdr.SorobanAuthorizationEntry): xdr.ScVal {
  const credentials = addressCredentials(entry.credentials);
  if (!credentials) throw new Error("This entry carries no holder signature");
  return credentials.signature;
}

export const encodeEntry = (entry: xdr.SorobanAuthorizationEntry): string =>
  entry.toXdr("base64");

export const decodeEntry = (text: string): xdr.SorobanAuthorizationEntry =>
  xdr.SorobanAuthorizationEntry.fromXdr(text, "base64");
