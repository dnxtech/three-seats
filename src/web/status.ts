/** Progress and errors for one action, shown next to the button that began it. */
import { h } from "./dom.ts";

export interface Status {
  element: HTMLElement;
  say(message: string | Node, kind?: "working" | "done" | "refused"): void;
  /** Runs an action, disabling `buttons` meanwhile and reporting a failure. */
  run(buttons: HTMLButtonElement[], action: () => Promise<void>): Promise<void>;
}

/** Turns a network or contract error into a sentence. */
export function explain(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const contract: Record<string, string> = {
    "#1": "A board needs three groups, three slots and three holders.",
    "#2": "Names and slots must be 1 to 48 bytes long.",
    "#3": "Groups, slots and holder addresses must all be different.",
    "#4": "There is no such board.",
    "#5": "These bookings were exchanged already; the approvals are out of date.",
    "#6": "Every group must take one of the other two booked slots.",
    "#7": "That board number is taken. Please try booking again.",
  };
  const code = /Error\(Contract, (#\d+)\)/.exec(message)?.[1];
  if (code && contract[code]) return contract[code];
  if (/Error\(Auth|Error\(Crypto/.test(message)) {
    return "An approval is missing, expired or does not match. No booking changes.";
  }
  if (/NotAllowedError|timed out or was not allowed/.test(message)) {
    return "The passkey request was cancelled.";
  }
  return message.split("\n")[0]!.slice(0, 300);
}

export function status(): Status {
  const element = h("p", { class: "status", role: "status", "aria-live": "polite" });
  const say: Status["say"] = (message, kind = "working") => {
    element.dataset.kind = kind;
    element.replaceChildren(message);
  };
  return {
    element,
    say,
    async run(buttons, action) {
      buttons.forEach((button) => (button.disabled = true));
      try {
        await action();
      } catch (error) {
        console.error(error);
        say(explain(error), "refused");
      } finally {
        buttons.forEach((button) => (button.disabled = false));
      }
    },
  };
}
