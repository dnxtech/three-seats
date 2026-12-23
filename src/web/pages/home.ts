/** Start: the sample board, booking your own, and your seat key. */
import { StrKey } from "@stellar/stellar-sdk";
import type { Booking } from "../../core/board.ts";
import { explorerContract } from "../../core/config.ts";
import { SAMPLE_GROUPS, SAMPLE_SLOTS } from "../../core/proof.ts";
import { copyButton, external, h, short } from "../dom.ts";
import * as session from "../session.ts";
import { status } from "../status.ts";
import * as store from "../store.ts";
import { connectWallet } from "../wallet.ts";

async function open(bookings: Booking[]) {
  location.hash = `#b=${await session.book(bookings)}`;
}

function sampleSection() {
  const report = status();
  const button = h(
    "button",
    { type: "button", class: "primary", "data-testid": "sample" },
    "Set up the sample board",
  );
  button.addEventListener("click", () =>
    report.run([button], async () => {
      report.say("Making three throwaway group keys and booking their slots…");
      await open(
        SAMPLE_GROUPS.map((group, i) => ({
          group,
          holder: store.newSampleKey().publicKey(),
          slot: SAMPLE_SLOTS[i]!,
        })),
      );
    }),
  );
  return h(
    "section",
    { class: "intro" },
    h("h1", {}, "Three groups. Three slots. One swap."),
    h(
      "p",
      {},
      "Each group can only make the time another one holds, so no two of them can " +
        "trade, and whoever gives up a slot first may end up with nothing. Here all " +
        "three sign the exact move they accept, and Stellar makes all three moves in " +
        "one transaction or none.",
    ),
    button,
    h(
      "p",
      { class: "fine" },
      "No wallet needed. Testnet only; the bookings are made-up.",
    ),
    report.element,
  );
}

const HOLDER_CHOICES = [
  ["sample", "A new sample key in this browser"],
  ["passkey", "My passkey seat"],
  ["wallet", "My Freighter wallet"],
  ["address", "Someone else's seat address"],
] as const;

function seatRow(i: number) {
  const group = h("input", {
    name: `group${i}`,
    value: SAMPLE_GROUPS[i]!,
    maxlength: "48",
    required: true,
  });
  const slot = h("input", {
    name: `slot${i}`,
    value: SAMPLE_SLOTS[i]!,
    maxlength: "48",
    required: true,
  });
  const choice = h(
    "select",
    { name: `holder${i}` },
    ...HOLDER_CHOICES.map(([value, label]) => h("option", { value }, label)),
  );
  const address = h("input", {
    name: `address${i}`,
    placeholder: "G… or C… seat address",
    "aria-label": `Seat address of group ${i + 1}`,
    hidden: true,
  });
  choice.addEventListener("change", () => {
    address.hidden = choice.value !== "address";
    address.required = choice.value === "address";
  });

  async function holder(): Promise<string> {
    if (choice.value === "sample") return store.newSampleKey().publicKey();
    if (choice.value === "wallet") return connectWallet();
    if (choice.value === "passkey") {
      const seat = store.passkeys().at(-1);
      if (!seat) throw new Error("Create a passkey seat below first");
      return seat.address;
    }
    const value = address.value.trim();
    if (!StrKey.isValidEd25519PublicKey(value) && !StrKey.isValidContract(value)) {
      throw new Error(`“${value}” is not a seat address`);
    }
    return value;
  }

  const element = h(
    "fieldset",
    {},
    h("legend", {}, `Group ${i + 1}`),
    h("label", {}, "Name", group),
    h("label", {}, "Booked slot", slot),
    h("label", {}, "Approves with", choice),
    address,
  );
  return {
    element,
    booking: async (): Promise<Booking> => ({
      group: group.value.trim(),
      slot: slot.value.trim(),
      holder: await holder(),
    }),
  };
}

function bookingSection() {
  const report = status();
  const rows = [0, 1, 2].map(seatRow);
  const submit = h("button", { type: "submit" }, "Book these three");
  const form = h("form", {}, ...rows.map((row) => row.element), submit, report.element);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void report.run([submit], async () => {
      const bookings: Booking[] = [];
      for (const row of rows) bookings.push(await row.booking());
      report.say("Booking the three slots on Testnet…");
      await open(bookings);
    });
  });
  return h(
    "details",
    { class: "card", "data-testid": "own-board" },
    h("summary", {}, "Book your own three slots"),
    form,
  );
}

function seatKeySection() {
  const report = status();
  const list = h("ul", { class: "seat-keys" });
  const draw = () =>
    list.replaceChildren(
      ...store.passkeys().map((seat) => {
        const forget = h("button", { type: "button", class: "quiet" }, "Forget");
        forget.addEventListener("click", () => {
          store.forgetPasskey(seat.address);
          draw();
        });
        return h(
          "li",
          { "data-testid": "passkey-seat" },
          h("strong", {}, seat.name),
          h("code", { title: seat.address }, short(seat.address)),
          copyButton("Copy address", seat.address),
          forget,
        );
      }),
    );
  draw();

  const name = h("input", { value: "My group", maxlength: "48", required: true });
  const create = h("button", { type: "submit" }, "Create a passkey seat");
  const form = h("form", { class: "inline" }, h("label", {}, "Name", name), create);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void report.run([create], async () => {
      report.say("Creating the passkey, then its account on Testnet…");
      const seat = await session.createPasskeySeat(name.value.trim());
      draw();
      report.say(`Passkey seat ready: ${seat.address}`, "done");
    });
  });

  const wallet = h(
    "button",
    { type: "button", class: "quiet" },
    "Show my Freighter address",
  );
  wallet.addEventListener("click", () =>
    report.run([wallet], async () => {
      const address = await connectWallet();
      report.say(
        h("span", {}, h("code", {}, address), " ", copyButton("Copy", address)),
        "done",
      );
    }),
  );

  return h(
    "details",
    { class: "card", "data-testid": "seat-key" },
    h("summary", {}, "Your seat key: passkey or wallet"),
    h(
      "p",
      {},
      "A seat address says who may approve a group's move. Create yours here, then " +
        "send it to whoever books the board.",
    ),
    form,
    list,
    wallet,
    report.element,
  );
}

function openSection() {
  const number = h("input", { type: "number", min: "1", required: true });
  const form = h(
    "form",
    { class: "inline card" },
    h("label", {}, "Open board number", number),
    h("button", { type: "submit" }, "Open"),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    location.hash = `#b=${number.value}`;
  });
  return form;
}

export function homePage(): HTMLElement {
  return h(
    "div",
    {},
    sampleSection(),
    bookingSection(),
    seatKeySection(),
    openSection(),
    h(
      "p",
      { class: "fine" },
      "Booking contract ",
      external(explorerContract(session.contractId), short(session.contractId)),
      " · ",
      h("a", { href: "#verify" }, "Check a recorded exchange"),
    ),
  );
}
