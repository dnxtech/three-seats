/** Chooses the page from the address fragment. */
import { readApproval } from "../core/approval.ts";
import { parseRequest, readApprovalCode } from "../core/links.ts";
import { h } from "./dom.ts";
import { approvePage } from "./pages/approve.ts";
import { boardPage } from "./pages/board.ts";
import { homePage } from "./pages/home.ts";
import { verifyPage } from "./pages/verify.ts";
import * as session from "./session.ts";
import { explain } from "./status.ts";

/** An approval opened as a link: file it on its board, then show the board. */
async function addFromLink(code: string): Promise<void> {
  const entry = readApprovalCode(code);
  const { board } = readApproval(entry, session.contractId);
  await session.collect(
    board,
    await session.chain.board(session.contractId, board),
    entry,
  );
  location.replace(`#b=${board}`);
}

async function page(fragment: string): Promise<HTMLElement | null> {
  const [name = "", value = ""] = fragment.slice(1).split("=", 2);
  if (name === "b" && /^\d+$/.test(value)) return boardPage(Number(value));
  const request = name === "approve" ? parseRequest(value) : null;
  if (request) return approvePage(request);
  if (name === "add") {
    await addFromLink(value);
    return null;
  }
  if (name === "verify") return verifyPage(value || null);
  return homePage();
}

const view = document.querySelector("main")!;
let latest = 0;

async function show() {
  const turn = ++latest;
  view.setAttribute("aria-busy", "true");
  view.replaceChildren(h("p", { class: "status" }, "Reading Testnet…"));
  let content: HTMLElement | null;
  try {
    content = await page(location.hash);
  } catch (error) {
    console.error(error);
    content = h(
      "section",
      { class: "card" },
      h("h1", {}, "That did not work"),
      h("p", { class: "status", "data-kind": "refused" }, explain(error)),
      h("a", { href: "#" }, "Start again"),
    );
  }
  // A newer navigation may have finished while this one was loading.
  if (turn !== latest || !content) return;
  view.replaceChildren(content);
  view.removeAttribute("aria-busy");
}

window.addEventListener("hashchange", () => void show());
void show();
