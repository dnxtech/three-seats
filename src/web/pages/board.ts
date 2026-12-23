/** One board: who holds what, who has approved, and the exchange. */
import { takesFor } from "../../core/board.ts";
import { isComplete } from "../../core/collect.ts";
import { explorerTx } from "../../core/config.ts";
import { deployment } from "../../core/deployment.ts";
import { prepareSwap } from "../../core/exchange.ts";
import { approvalCode, readApprovalCode, requestFragment } from "../../core/links.ts";
import { verifyExchange, type Verification } from "../../core/verify.ts";
import { approveButton } from "../approve-button.ts";
import { copyButton, external, h, short } from "../dom.ts";
import { proofPanel } from "../proof-panel.ts";
import * as session from "../session.ts";
import { status } from "../status.ts";
import * as store from "../store.ts";

export const pageUrl = (fragment: string) =>
  `${location.origin}${location.pathname}${fragment}`;

export async function boardPage(boardId: number): Promise<HTMLElement> {
  const { chain, contractId } = session;
  let board = await chain.board(contractId, boardId);
  // Rows stay in the order the slots were first booked.
  const first = board.round === 0 ? board : await chain.board(contractId, boardId, 0);
  const slots = first.bookings.map((booking) => booking.slot);
  const groups = first.bookings.map((booking) => booking.group);

  /** The verified exchange that led to the bookings shown, if done here. */
  let proof: Verification | null = null;
  let preparingNext = false;
  const report = status();
  const root = h("div", {});

  const held = () => store.collected(boardId, board.round);
  const rotation = () => held()[0]?.rotation ?? store.rotationChoice(boardId);

  async function showProof(hash: string) {
    const result = await verifyExchange(chain, deployment, hash);
    if (result.board === boardId && result.round + 1 === board.round) proof = result;
  }

  function seatTicket(seat: number) {
    const booking = board.bookings[seat]!;
    const approved = held().some((item) => item.seat === seat);
    const kind = session.signerKind(booking.holder);
    const moved = proof && !preparingNext ? proof.seats[seat] : null;
    const actions: HTMLElement[] = [];

    if (!moved && !approved) {
      if (kind) {
        const button = approveButton(kind, `approve-${seat}`);
        button.addEventListener("click", () =>
          report.run([button], async () => {
            report.say(`Waiting for ${booking.group} to approve…`);
            const entry = await session.approve(boardId, board, seat, rotation());
            await session.collect(boardId, board, entry);
            report.say(`${booking.group} approved. Nothing has moved yet.`, "done");
            draw();
          }),
        );
        actions.push(button);
      }
      if (kind !== "sample") {
        const link = pageUrl(
          requestFragment({
            board: boardId,
            round: board.round,
            rotation: rotation(),
          }),
        );
        actions.push(copyButton("Copy approval request link", link));
      }
    }

    const approval = held().find((item) => item.seat === seat);
    return h(
      "article",
      {
        class: `ticket group-${groups.indexOf(booking.group)}`,
        "data-group": booking.group,
        "data-testid": "ticket",
      },
      h("h3", {}, booking.group),
      h(
        "p",
        { class: "holder", title: booking.holder },
        short(booking.holder),
        kind ? ` · ${session.SIGNER_LABELS[kind]}` : "",
      ),
      moved
        ? h("p", { class: "move" }, `Was ${moved.gave}`)
        : h(
            "p",
            { class: "move" },
            "Would give ",
            h("b", {}, booking.slot),
            " and take ",
            h("b", {}, takesFor(board, rotation())[seat]!),
          ),
      moved
        ? h("span", { class: "stamp" }, "Moved")
        : approved
          ? h("span", { class: "stamp", "data-testid": "signed" }, "Signed")
          : h("span", { class: "waiting" }, "Not approved"),
      h("div", { class: "actions" }, ...actions),
      approval
        ? h(
            "details",
            {},
            h("summary", {}, "Approval code"),
            h("textarea", { readonly: true, rows: "3" }, approvalCode(approval.entry)),
          )
        : null,
    );
  }

  function timetable() {
    return h(
      "ol",
      { class: "timetable" },
      ...slots.map((slot) => {
        const seat = board.bookings.findIndex((booking) => booking.slot === slot);
        return h(
          "li",
          { "data-testid": "row" },
          h("span", { class: "slot" }, slot),
          seatTicket(seat),
        );
      }),
    );
  }

  function inbox() {
    const text = h("textarea", {
      rows: "2",
      placeholder: "Paste an approval code or link",
      "aria-label": "Approval code or link",
    });
    const file = h("input", { type: "file", "aria-label": "Approval file" });
    const add = h("button", { type: "button" }, "Add approval");
    file.addEventListener("change", async () => {
      text.value = (await file.files?.[0]?.text()) ?? "";
    });
    add.addEventListener("click", () =>
      report.run([add], async () => {
        report.say("Checking the signature…");
        const entry = readApprovalCode(text.value);
        const { seat } = await session.collect(boardId, board, entry);
        report.say(`Added ${board.bookings[seat]!.group}'s approval.`, "done");
        draw();
      }),
    );
    return h(
      "details",
      { class: "card", "data-testid": "inbox" },
      h("summary", {}, "Add an approval someone sent you"),
      text,
      file,
      add,
    );
  }

  async function swap(button: HTMLButtonElement) {
    const approvals = held();
    report.say("Simulating with the three approvals enforced…");
    const payer = await session.readyFeePayer();
    const transaction = await prepareSwap(chain, contractId, payer, {
      board: boardId,
      round: board.round,
      takes: takesFor(board, rotation()),
      approvals: approvals.map((item) => item.entry),
    });
    button.textContent = "Pending…";
    const { hash } = await chain.submit(transaction, payer, (sent) =>
      report.say(
        h(
          "span",
          {},
          "Pending. The schedule still shows the old bookings. ",
          external(explorerTx(sent), short(sent)),
        ),
      ),
    );
    store.rememberExchange(boardId, hash);
    board = await chain.board(contractId, boardId);
    preparingNext = false;
    report.say("Confirmed. Checking each holder's authorization…");
    await showProof(hash);
    draw();
    report.say("Swapped. All three bookings moved in one transaction.", "done");
  }

  /** Shows that the network refuses the exchange without all three. */
  async function tryShort() {
    const approvals = held();
    report.say("Asking the network to swap anyway…");
    const payer = await session.readyFeePayer();
    try {
      await prepareSwap(chain, contractId, payer, {
        board: boardId,
        round: board.round,
        takes: takesFor(board, rotation()),
        approvals: approvals.map((item) => item.entry),
      });
    } catch (error) {
      if (!/Error\(Auth/.test(String(error))) throw error;
      board = await chain.board(contractId, boardId);
      draw();
      report.say(
        `Refused by the network with ${approvals.length} of 3 approvals ` +
          "(simulated, nothing sent). No booking changed.",
        "refused",
      );
      return;
    }
    throw new Error("The network did not refuse; this should never happen");
  }

  function controls() {
    if (proof && !preparingNext) {
      const next = h("button", { type: "button" }, "Prepare another exchange");
      next.addEventListener("click", () => {
        preparingNext = true;
        report.say("");
        draw();
      });
      return h("div", { class: "controls" }, next);
    }
    const count = held().length;
    const turn = h(
      "button",
      { type: "button", class: "quiet" },
      count ? "Discard approvals" : "Turn the other way",
    );
    turn.addEventListener("click", () => {
      if (count) store.saveCollected(boardId, board.round, []);
      else store.chooseRotation(boardId, rotation() === 1 ? 2 : 1);
      report.say("");
      draw();
    });
    const go = h(
      "button",
      { type: "button", class: "primary", "data-testid": "swap" },
      "Swap three slots",
    );
    go.disabled = !isComplete(held());
    go.addEventListener("click", () =>
      report.run([go], async () => {
        try {
          await swap(go);
        } finally {
          go.textContent = "Swap three slots";
        }
      }),
    );
    const test = h(
      "button",
      { type: "button", class: "quiet", "data-testid": "try-short" },
      `Try it with only ${count}`,
    );
    test.hidden = isComplete(held());
    test.addEventListener("click", () => report.run([test], tryShort));
    return h(
      "div",
      { class: "controls" },
      h("p", { class: "count", "data-testid": "count" }, `${count} of 3 approved`),
      go,
      test,
      turn,
    );
  }

  function draw() {
    const places = new Map(
      [...root.querySelectorAll<HTMLElement>("[data-group]")].map((ticket) => [
        ticket.dataset.group,
        ticket.getBoundingClientRect().top,
      ]),
    );
    root.replaceChildren(
      h(
        "header",
        { class: "board-head" },
        h("h1", {}, `Board ${boardId}`),
        h("p", {}, `${board.round} exchange${board.round === 1 ? "" : "s"} so far`),
      ),
      timetable(),
      controls(),
      report.element,
      ...(proof && !preparingNext
        ? [proofPanel(proof, deployment.horizonUrl)]
        : [inbox()]),
    );
    // Tickets slide from the row they were in to the row they are in now.
    for (const ticket of root.querySelectorAll<HTMLElement>("[data-group]")) {
      const before = places.get(ticket.dataset.group);
      const moved =
        before === undefined ? 0 : before - ticket.getBoundingClientRect().top;
      if (moved) {
        ticket.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], {
          duration: 900,
          easing: "cubic-bezier(.6,0,.2,1)",
        });
      }
    }
  }

  const last = store.lastExchange(boardId);
  if (last) await showProof(last).catch((error) => console.error(error));
  draw();
  return root;
}
