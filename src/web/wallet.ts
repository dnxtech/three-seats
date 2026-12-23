/**
 * The Freighter browser wallet. Tested against a stand-in only, not the real
 * extension; authorizeEntry rejects any signature that does not match.
 */
import { isConnected, requestAccess, signAuthEntry } from "@stellar/freighter-api";
import type { SigningCallback } from "@stellar/stellar-sdk";

export async function connectWallet(): Promise<string> {
  const connection = await isConnected();
  if (!connection.isConnected) {
    throw new Error("No Freighter wallet was found in this browser");
  }
  const { address, error } = await requestAccess();
  if (error || !address) throw new Error("The wallet did not share an address");
  return address;
}

export function walletSigner(
  address: string,
  networkPassphrase: string,
): SigningCallback {
  return async (preimage) => {
    const { signedAuthEntry, error } = await signAuthEntry(preimage.toXdr("base64"), {
      address,
      networkPassphrase,
    });
    if (error || !signedAuthEntry) throw new Error("The wallet did not sign");
    return {
      signature: Uint8Array.from(atob(signedAuthEntry), (c) => c.charCodeAt(0)),
      publicKey: address,
    };
  };
}

let detected: Promise<boolean> | null = null;

/** Whether the extension is installed. Asked once; it can take a moment. */
export const walletInstalled = () =>
  (detected ??= isConnected()
    .then((answer) => answer.isConnected)
    .catch(() => false));
