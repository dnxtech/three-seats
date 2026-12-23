/** Small helpers for building the page. Text is always set as text, never HTML. */

type Child = Node | string | null | undefined | false;
type Props = Record<string, string | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === "function") element.addEventListener(name, value);
    else if (value === true) element.setAttribute(name, "");
    else if (value !== undefined && value !== false) element.setAttribute(name, value);
  }
  element.append(...children.filter((child): child is Node | string => !!child));
  return element;
}

export const short = (text: string) =>
  text.length > 14 ? `${text.slice(0, 5)}…${text.slice(-5)}` : text;

export const external = (href: string, label: string) =>
  h("a", { href, target: "_blank", rel: "noreferrer" }, label);

/** A button that copies text and says so. */
export function copyButton(label: string, text: string) {
  const button = h("button", { type: "button", class: "quiet" }, label);
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = label), 1500);
  });
  return button;
}

export function downloadLink(label: string, filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  return h("a", { href: url, download: filename, class: "download" }, label);
}
