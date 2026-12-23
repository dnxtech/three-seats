/** Passkey signatures: the form the contract takes and the off-chain check. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertionFromScVal,
  assertionToScVal,
  compactSignature,
  verifyAssertion,
} from "../src/core/passkey.ts";
import { softwarePasskey } from "./software-passkey.ts";

const HALF_ORDER = 0x7fffffff800000007fffffffffffffffde737d56d38bcf4279dce5617e3192a8n;
const payload = new Uint8Array(32).fill(7);

test("accepts the passkey's signature of exactly this payload", async () => {
  const passkey = softwarePasskey();
  const assertion = passkey.assert(payload);
  assert.equal(await verifyAssertion(passkey.point, payload, assertion), true);

  const other = new Uint8Array(32).fill(8);
  assert.equal(await verifyAssertion(passkey.point, other, assertion), false);
  const stranger = softwarePasskey();
  assert.equal(await verifyAssertion(stranger.point, payload, assertion), false);
  const unverifiedUser = passkey.assert(payload, 0x01);
  assert.equal(await verifyAssertion(passkey.point, payload, unverifiedUser), false);
});

test("signatures are converted to 64 bytes with a low s", () => {
  const passkey = softwarePasskey();
  // Node picks either half for s, so a few rounds cover both cases.
  for (let i = 0; i < 20; i++) {
    const { signature } = passkey.assert(payload);
    assert.equal(signature.length, 64);
    const s = BigInt(`0x${Buffer.from(signature.slice(32)).toString("hex")}`);
    assert.ok(s <= HALF_ORDER);
  }
  assert.throws(() => compactSignature(new Uint8Array([1, 2, 3])), /DER/);
});

test("an assertion survives the trip through its contract value", () => {
  const assertion = softwarePasskey().assert(payload);
  assert.deepEqual(assertionFromScVal(assertionToScVal(assertion)), assertion);
});
