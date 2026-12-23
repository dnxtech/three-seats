/** The button that asks one holder to approve. */
import { h } from "./dom.ts";
import type { SignerKind } from "./session.ts";
import { walletInstalled } from "./wallet.ts";

const LABELS: Record<SignerKind, string> = {
  sample: "Approve (sample key)",
  passkey: "Approve with passkey",
  wallet: "Approve with Freighter",
};

/**
 * A wallet button stays hidden unless Freighter is installed: any ordinary
 * address might be a wallet's, and this browser cannot tell whose.
 */
export function approveButton(kind: SignerKind, testId: string, style = "") {
  const button = h(
    "button",
    { type: "button", class: kind === "wallet" ? "quiet" : style, "data-testid": testId },
    LABELS[kind],
  );
  if (kind === "wallet") {
    button.hidden = true;
    void walletInstalled().then((installed) => (button.hidden = !installed));
  }
  return button;
}
