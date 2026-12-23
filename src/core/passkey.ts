/**
 * Passkey (WebAuthn) signatures in the form the passkey account contract takes,
 * and the same check the contract makes, using only WebCrypto.
 */
import { scValToNative, xdr } from "@stellar/stellar-sdk";

export interface Assertion {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  /** `r || s`, 64 bytes, with s in the lower half of the curve order. */
  signature: Uint8Array;
}

/** Order of the P-256 group. */
const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const toBigInt = (bytes: Uint8Array) =>
  bytes.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);

function toBytes32(value: bigint): Uint8Array {
  const bytes = new Uint8Array(32);
  for (let i = 31; i >= 0; i--, value >>= 8n) bytes[i] = Number(value & 0xffn);
  return bytes;
}

/**
 * Converts an authenticator's DER signature to `r || s`. Stellar accepts only
 * the lower of the two equivalent values of s.
 */
export function compactSignature(der: Uint8Array): Uint8Array {
  // SEQUENCE { INTEGER r, INTEGER s }, all lengths below 128 for P-256.
  const integer = (at: number) => {
    const length = der[at + 1];
    if (der[at] !== 0x02 || length === undefined) {
      throw new Error("Not a DER signature");
    }
    const value = der.subarray(at + 2, at + 2 + length);
    return { value: toBigInt(value), next: at + 2 + length };
  };
  if (der[0] !== 0x30) throw new Error("Not a DER signature");
  const r = integer(2);
  const s = integer(r.next);
  const low = s.value > ORDER / 2n ? ORDER - s.value : s.value;
  return new Uint8Array([...toBytes32(r.value), ...toBytes32(low)]);
}

/** The uncompressed point at the end of a P-256 SubjectPublicKeyInfo. */
export function publicKeyPoint(spki: Uint8Array): Uint8Array {
  const point = spki.slice(-65);
  if (point.length !== 65 || point[0] !== 0x04) {
    throw new Error("The passkey is not a P-256 key");
  }
  return point;
}

export function base64url(bytes: Uint8Array): string {
  const binary = String.fromCharCode(...bytes);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

const bytesVal = (bytes: Uint8Array) =>
  xdr.ScVal.scvBytes(bytes as unknown as Parameters<typeof xdr.ScVal.scvBytes>[0]);

/** The contract's `Assertion` struct. Map keys must be in sorted order. */
export function assertionToScVal(assertion: Assertion): xdr.ScVal {
  const field = (name: string, value: Uint8Array) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: bytesVal(value) });
  return xdr.ScVal.scvMap([
    field("authenticator_data", assertion.authenticatorData),
    field("client_data_json", assertion.clientDataJSON),
    field("signature", assertion.signature),
  ]);
}

export function assertionFromScVal(value: xdr.ScVal): Assertion {
  const fields = scValToNative(value) as Record<string, Uint8Array>;
  const { authenticator_data, client_data_json, signature } = fields;
  if (!authenticator_data || !client_data_json || !signature) {
    throw new Error("Not a passkey signature");
  }
  return {
    authenticatorData: new Uint8Array(authenticator_data),
    clientDataJSON: new Uint8Array(client_data_json),
    signature: new Uint8Array(signature),
  };
}

/** True when the passkey `point` signed exactly `payload`. */
export async function verifyAssertion(
  point: Uint8Array,
  payload: Uint8Array,
  assertion: Assertion,
): Promise<boolean> {
  const { authenticatorData, clientDataJSON, signature } = assertion;
  const client = JSON.parse(new TextDecoder().decode(clientDataJSON)) as {
    type?: string;
    challenge?: string;
  };
  const presentAndVerified = 0x05;
  if (
    client.type !== "webauthn.get" ||
    client.challenge !== base64url(payload) ||
    ((authenticatorData[32] ?? 0) & presentAndVerified) !== presentAndVerified
  ) {
    return false;
  }
  const algorithm = { name: "ECDSA", namedCurve: "P-256" };
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(point),
    algorithm,
    false,
    ["verify"],
  );
  const clientHash = await crypto.subtle.digest(
    "SHA-256",
    new Uint8Array(clientDataJSON),
  );
  return crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new Uint8Array(signature),
    new Uint8Array([...authenticatorData, ...new Uint8Array(clientHash)]),
  );
}
