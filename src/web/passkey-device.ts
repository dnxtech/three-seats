/** Creating and using a passkey through the browser's WebAuthn API. */
import type { SigningCallback } from "@stellar/stellar-sdk";
import {
  assertionToScVal,
  base64url,
  compactSignature,
  publicKeyPoint,
} from "../core/passkey.ts";

const bytes = (buffer: ArrayBuffer) => new Uint8Array(buffer);

const fromBase64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );

/** Makes a passkey on this device. Returns its id and P-256 public key. */
export async function createPasskey(name: string) {
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Three Seats" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name,
        displayName: name,
      },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "required",
      },
    },
  })) as PublicKeyCredential | null;
  const response = credential?.response as AuthenticatorAttestationResponse | undefined;
  const spki = response?.getPublicKey();
  if (!credential || !spki) throw new Error("This browser did not create a passkey");
  return {
    credentialId: base64url(bytes(credential.rawId)),
    publicKey: publicKeyPoint(bytes(spki)),
  };
}

/** Signs an approval with the passkey: the challenge is the approval itself. */
export function passkeySigner(credentialId: string, account: string): SigningCallback {
  return async (_preimage, payload) => {
    const credential = (await navigator.credentials.get({
      publicKey: {
        challenge: new Uint8Array(payload!),
        allowCredentials: [{ type: "public-key", id: fromBase64url(credentialId) }],
        userVerification: "required",
      },
    })) as PublicKeyCredential;
    const response = credential.response as AuthenticatorAssertionResponse;
    return {
      address: account,
      signatureScVal: assertionToScVal({
        authenticatorData: bytes(response.authenticatorData),
        clientDataJSON: bytes(response.clientDataJSON),
        signature: compactSignature(bytes(response.signature)),
      }),
    };
  };
}
