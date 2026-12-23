/**
 * A stand-in for an authenticator, for tests: the same bytes a browser returns,
 * signed with a P-256 key held in memory.
 */
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import type { SigningCallback } from "@stellar/stellar-sdk";
import {
  assertionToScVal,
  base64url,
  compactSignature,
  publicKeyPoint,
  type Assertion,
} from "../src/core/passkey.ts";

export function softwarePasskey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const point = publicKeyPoint(publicKey.export({ type: "spki", format: "der" }));

  function assert(payload: Uint8Array, flags = 0x05): Assertion {
    const authenticatorData = new Uint8Array(37);
    authenticatorData[32] = flags;
    const clientDataJSON = new TextEncoder().encode(
      JSON.stringify({
        type: "webauthn.get",
        challenge: base64url(payload),
        origin: "http://localhost:4303",
      }),
    );
    const clientHash = createHash("sha256").update(clientDataJSON).digest();
    const der = sign(
      "sha256",
      Buffer.concat([authenticatorData, clientHash]),
      privateKey,
    );
    return { authenticatorData, clientDataJSON, signature: compactSignature(der) };
  }

  const signer =
    (account: string): SigningCallback =>
    async (_preimage, payload) => ({
      address: account,
      signatureScVal: assertionToScVal(assert(payload!)),
    });

  return { point, assert, signer };
}
