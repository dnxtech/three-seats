/** Shows what an independent check of a confirmed exchange found. */
import { explorerTx } from "../core/config.ts";
import type { Verification } from "../core/verify.ts";
import { external, h, short } from "./dom.ts";

export function proofPanel(result: Verification, horizonUrl: string) {
  const rows = result.seats.map((seat) =>
    h(
      "tr",
      {},
      h("th", { scope: "row" }, seat.group),
      h("td", {}, seat.gave),
      h("td", {}, seat.took),
      h(
        "td",
        { title: seat.holder },
        `${short(seat.holder)} · ${seat.signedWith} signature valid`,
      ),
    ),
  );
  return h(
    "section",
    { class: "proof", "data-testid": "proof" },
    h("h2", {}, "Checked against the ledger"),
    h(
      "p",
      {},
      `Each holder's signed authorization in the confirmed transaction matches ` +
        `the slot that holder gave up and the slot they now hold.`,
    ),
    h(
      "table",
      {},
      h(
        "thead",
        {},
        h(
          "tr",
          {},
          ...["Group", "Signed to give", "Signed to take", "Signed by"].map((t) =>
            h("th", { scope: "col" }, t),
          ),
        ),
      ),
      h("tbody", {}, ...rows),
    ),
    h("p", { class: "hash" }, `Transaction ${result.hash}`),
    h(
      "p",
      {},
      `Ledger ${result.ledger} · `,
      external(explorerTx(result.hash), "Stellar Expert"),
      " · ",
      external(`${horizonUrl}/transactions/${result.hash}`, "Horizon"),
      " · ",
      h("a", { href: `#verify=${result.hash}` }, "Check it again"),
    ),
  );
}
