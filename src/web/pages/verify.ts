/** Checks any confirmed exchange from the ledger alone. */
import { explorerTx } from "../../core/config.ts";
import { deployment } from "../../core/deployment.ts";
import { verifyExchange } from "../../core/verify.ts";
import { external, h, short } from "../dom.ts";
import { proofPanel } from "../proof-panel.ts";
import * as session from "../session.ts";
import { status } from "../status.ts";

export function verifyPage(requested: string | null): HTMLElement {
  const { proof } = deployment;
  const report = status();
  const result = h("div", {});
  const input = h("input", {
    value: requested ?? proof?.swapTx ?? "",
    size: "64",
    "aria-label": "Transaction hash",
    spellcheck: "false",
  });
  const button = h("button", { type: "submit", class: "primary" }, "Check");

  const check = () =>
    report.run([button], async () => {
      result.replaceChildren();
      report.say("Reading the transaction and bookings from Testnet…");
      const verification = await verifyExchange(
        session.chain,
        deployment,
        input.value.trim(),
      );
      result.replaceChildren(proofPanel(verification, deployment.horizonUrl));
      report.say("Verified: all three holders approved exactly this move.", "done");
    });

  const form = h("form", { class: "inline" }, input, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void check();
  });
  if (requested) void check();

  const recorded = (label: string, hash: string) =>
    h("li", {}, `${label}: `, external(explorerTx(hash), short(hash)));

  return h(
    "div",
    {},
    h("h1", {}, "Check an exchange"),
    h(
      "p",
      {},
      "This reads the confirmed transaction from Horizon and the bookings before " +
        "and after it from the contract, then checks each holder's signature " +
        "against the slot they gave up and the slot they took.",
    ),
    form,
    report.element,
    result,
    proof
      ? h(
          "section",
          { class: "card" },
          h("h2", {}, "Recorded at deployment"),
          h(
            "ul",
            {},
            recorded("Refused with two approvals", proof.missingApprovalTx),
            recorded("Refused with a wrong slot", proof.wrongSlotTx),
            recorded("Exchanged with all three", proof.swapTx),
          ),
        )
      : null,
  );
}
