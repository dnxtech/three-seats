/** A holder's view of an approval request: read the move, sign it, send it back. */
import { takesFor } from "../../core/board.ts";
import { approvalCode, type Request } from "../../core/links.ts";
import { approveButton } from "../approve-button.ts";
import { copyButton, downloadLink, h, short } from "../dom.ts";
import * as session from "../session.ts";
import { status } from "../status.ts";
import { pageUrl } from "./board.ts";

export async function approvePage(request: Request): Promise<HTMLElement> {
  const { board: boardId, rotation } = request;
  // Read from the chain: the link only says which exchange is being asked for.
  const board = await session.chain.board(session.contractId, boardId);
  if (board.round !== request.round) {
    return h(
      "section",
      { class: "card" },
      h("h1", {}, "This request is out of date"),
      h("p", {}, "The bookings on this board have been exchanged since it was sent."),
      h("a", { href: `#b=${boardId}` }, "See the board"),
    );
  }
  const takes = takesFor(board, rotation);
  const report = status();
  const result = h("div", {});

  const moves = board.bookings.map((booking, seat) => {
    const kind = session.signerKind(booking.holder);
    const row = h(
      "article",
      { class: `ticket group-${seat}` },
      h("h3", {}, booking.group),
      h(
        "p",
        { class: "move" },
        "Gives ",
        h("b", {}, booking.slot),
        " and takes ",
        h("b", {}, takes[seat]!),
      ),
      h("p", { class: "holder", title: booking.holder }, short(booking.holder)),
    );
    if (!kind) return row;
    const button = approveButton(kind, `sign-${seat}`, "primary");
    button.addEventListener("click", () =>
      report.run([button], async () => {
        report.say("Waiting for your signature…");
        const entry = await session.approve(boardId, board, seat, rotation);
        await session.collect(boardId, board, entry);
        const code = approvalCode(entry);
        const link = pageUrl(`#add=${code}`);
        result.replaceChildren(
          h(
            "section",
            { class: "card", "data-testid": "signed-result" },
            h("h2", {}, `Signed for ${booking.group}`),
            h("p", {}, "Send this back to whoever runs the board, any way you like."),
            h("textarea", { readonly: true, rows: "4", "data-testid": "code" }, code),
            h(
              "div",
              { class: "actions" },
              copyButton("Copy link", link),
              copyButton("Copy code", code),
              downloadLink("Download file", `approval-board-${boardId}.txt`, code),
            ),
            h("a", { href: `#b=${boardId}` }, "Open the board in this browser"),
          ),
        );
        report.say("Approved. Nothing moves until all three have.", "done");
      }),
    );
    row.append(button);
    return row;
  });

  return h(
    "div",
    {},
    h("h1", {}, `Approve your move on board ${boardId}`),
    h(
      "p",
      {},
      "You approve only your own line. It is used only if the other two groups " +
        "approve too, and it lapses in about a day.",
    ),
    ...moves,
    report.element,
    result,
  );
}
