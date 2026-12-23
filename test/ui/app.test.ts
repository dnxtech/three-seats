/**
 * Drives the built app in installed Google Chrome against public Testnet.
 * Nothing is stubbed: every booking, approval and exchange is real.
 *
 * SHOTS=<folder> also saves screenshots.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { buildWeb } from "../../scripts/build-web.ts";
import { serve } from "../../scripts/static-server.ts";

const TIMEOUT = 90_000;
const shots = process.env.SHOTS;
const problems: string[] = [];
let server: Server;
let browser: Browser;
let url: string;

before(async () => {
  server = await serve(await buildWeb(mkdtempSync(join(tmpdir(), "three-seats-"))), 0);
  url = `http://localhost:${(server.address() as AddressInfo).port}/`;
  browser = await chromium.launch({ channel: "chrome" });
  if (shots) mkdirSync(shots, { recursive: true });
});

after(async () => {
  await browser?.close();
  server?.close();
});

/** A page in its own browser profile, so it shares no keys with another. */
async function newBrowser(): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT);
  page.on("pageerror", (error) => problems.push(error.message));
  await page.goto(url);
  return page;
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
}

/** The groups in slot order, top row first. */
const order = (page: Page) => page.locator('[data-testid="row"] h3').allTextContents();

const statusText = (page: Page, text: RegExp) =>
  page.getByRole("status").filter({ hasText: text }).waitFor();

test("the sample board swaps with no wallet, and not before all three approve", async () => {
  const page = await newBrowser();
  await shot(page, "01-home");
  await page.getByTestId("sample").click();
  await page.getByTestId("ticket").first().waitFor();
  const before = await order(page);
  assert.equal(before.length, 3);
  assert.equal(await page.getByTestId("swap").isDisabled(), true);

  for (const seat of [0, 1]) {
    await page.getByTestId(`approve-${seat}`).click();
    await statusText(page, /approved\. Nothing has moved/);
    await page.getByTestId(`approve-${seat}`).waitFor({ state: "detached" });
  }
  assert.equal(await page.getByTestId("swap").isDisabled(), true);
  await page.getByTestId("try-short").click();
  await statusText(page, /Refused by the network with 2 of 3/);
  assert.deepEqual(await order(page), before);
  await shot(page, "02-refused");

  await page.getByTestId("approve-2").click();
  await page.getByTestId("swap").and(page.locator(":enabled")).waitFor();
  await shot(page, "03-ready");
  await page.getByTestId("swap").click();
  await page.getByTestId("proof").waitFor();
  assert.deepEqual(await order(page), [before[2], before[0], before[1]]);
  assert.match((await page.getByTestId("proof").textContent())!, /key signature valid/);
  await page.waitForTimeout(1000);
  await shot(page, "04-swapped");

  // The same result, reached from the transaction alone in a fresh browser.
  const hash = (await page.locator(".hash").textContent())!.split(" ")[1]!;
  const judge = await newBrowser();
  await judge.goto(`${url}#verify=${hash}`);
  await judge.getByTestId("proof").waitFor();
  await statusText(judge, /Verified: all three/);
  await shot(judge, "05-verify");
});

test("a holder approves with a passkey in another browser and sends it back", async () => {
  const holder = await newBrowser();
  const devtools = await holder.context().newCDPSession(holder);
  await devtools.send("WebAuthn.enable");
  await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await holder.getByTestId("seat-key").locator("summary").click();
  await holder.getByRole("button", { name: "Create a passkey seat" }).click();
  await statusText(holder, /Passkey seat ready/);
  await holder.getByRole("button", { name: "Copy address" }).click();
  const address = await holder.evaluate(() => navigator.clipboard.readText());
  assert.match(address, /^C[A-Z2-7]{55}$/);

  const organizer = await newBrowser();
  await organizer.getByTestId("own-board").locator("summary").click();
  await organizer.locator('select[name="holder1"]').selectOption("address");
  await organizer.locator('input[name="address1"]').fill(address);
  await organizer.locator('input[name="slot0"]').fill("Fri 17:00");
  await organizer.locator('input[name="slot1"]').fill("Fri 18:30");
  await organizer.locator('input[name="slot2"]').fill("Fri 20:00");
  await shot(organizer, "06-own-board");
  await organizer.getByRole("button", { name: "Book these three" }).click();
  await organizer.getByTestId("ticket").first().waitFor();
  const before = await order(organizer);

  await organizer.getByRole("button", { name: "Copy approval request link" }).click();
  const request = await organizer.evaluate(() => navigator.clipboard.readText());
  assert.match(request, /#approve=\d+\.0\.1$/);
  for (const seat of [0, 2]) {
    await organizer.getByTestId(`approve-${seat}`).click();
    await organizer.getByTestId(`approve-${seat}`).waitFor({ state: "detached" });
  }

  await holder.goto(request);
  await holder.getByTestId("sign-1").click();
  const code = await holder.getByTestId("code").inputValue();
  await shot(holder, "07-passkey-signed");

  // A code that was altered on the way is refused.
  const inbox = organizer.getByTestId("inbox");
  await inbox.locator("summary").click();
  const damaged =
    code.slice(0, -40) + (code.at(-40) === "A" ? "B" : "A") + code.slice(-39);
  await inbox.locator("textarea").fill(damaged);
  await inbox.getByRole("button", { name: "Add approval" }).click();
  await organizer.locator('.status[data-kind="refused"]').waitFor();
  assert.equal(await organizer.getByTestId("swap").isDisabled(), true);

  await inbox.locator("textarea").fill(code);
  await inbox.getByRole("button", { name: "Add approval" }).click();
  await statusText(organizer, /Added Night Choir/);
  await organizer.getByTestId("swap").click();
  await organizer.getByTestId("proof").waitFor();
  assert.deepEqual(await order(organizer), [before[2], before[0], before[1]]);
  assert.match(
    (await organizer.getByTestId("proof").textContent())!,
    /passkey signature valid/,
  );
  await organizer.waitForTimeout(1000);
  await shot(organizer, "08-passkey-swapped");

  await organizer.setViewportSize({ width: 390, height: 844 });
  await shot(organizer, "09-narrow");
  assert.deepEqual(problems, []);
});
