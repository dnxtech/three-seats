/** The verifier, on two real Testnet exchanges and on altered copies of them. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { checkExchange, type Evidence } from "../src/core/verify.ts";
import fixtures from "./fixtures/exchanges.json" with { type: "json" };

type Recorded = (typeof fixtures)["passkey"];

function evidence(recorded: Recorded): Evidence {
  const { contractId, passkeyWasmHash, networkPassphrase } = fixtures;
  return {
    deployment: { contractId, passkeyWasmHash, networkPassphrase },
    successful: true,
    envelopeXdr: recorded.envelopeXdr,
    before: structuredClone(recorded.before),
    after: structuredClone(recorded.after),
    passkeys: new Map(
      recorded.passkeys.map((account) => [
        account.address,
        {
          wasmHash: account.wasmHash,
          publicKey: new Uint8Array(Buffer.from(account.publicKey, "hex")),
        },
      ]),
    ),
  };
}

/** The envelope with its authorization entries changed after signing. */
function withAuth(
  recorded: Recorded,
  change: (auth: xdr.SorobanAuthorizationEntry[]) => xdr.SorobanAuthorizationEntry[],
): Evidence {
  const transaction = TransactionBuilder.fromXdr(
    recorded.envelopeXdr,
    fixtures.networkPassphrase,
  );
  const envelope = transaction.toEnvelope();
  assert.equal(envelope.type, "envelopeTypeTx");
  const body = envelope.value.tx.operations[0]!.body;
  assert.equal(body.type, "invokeHostFunction");
  const operation = body.value as { auth: xdr.SorobanAuthorizationEntry[] };
  operation.auth = change([...operation.auth]);
  return { ...evidence(recorded), envelopeXdr: envelope.toXdr("base64") };
}

test("matches each holder's signature to the slots before and after", async () => {
  const seats = await checkExchange(evidence(fixtures.keys));
  assert.deepEqual(
    seats.map((seat) => [seat.group, seat.gave, seat.took, seat.signedWith]),
    [
      ["Brass Quintet", "Tue 18:00", "Tue 19:30", "key"],
      ["Night Choir", "Tue 19:30", "Tue 21:00", "key"],
      ["String Trio", "Tue 21:00", "Tue 18:00", "key"],
    ],
  );
});

test("checks a passkey holder's signature too", async () => {
  const seats = await checkExchange(evidence(fixtures.passkey));
  assert.deepEqual(
    seats.map((seat) => seat.signedWith),
    ["key", "passkey", "key"],
  );
});

test("refuses a failed transaction", async () => {
  await assert.rejects(
    checkExchange({ ...evidence(fixtures.keys), successful: false }),
    /failed/,
  );
});

test("refuses bookings the holders did not approve", async () => {
  const altered = evidence(fixtures.keys);
  const [first, second] = altered.after.bookings;
  [first!.slot, second!.slot] = [second!.slot, first!.slot];
  await assert.rejects(checkExchange(altered), /approved giving/);
});

test("refuses a changed holder", async () => {
  const altered = evidence(fixtures.keys);
  altered.after.bookings[0]!.holder = altered.after.bookings[1]!.holder;
  await assert.rejects(checkExchange(altered), /holder of .* changed/);
});

test("refuses a missing approval, even with a success status", async () => {
  const altered = withAuth(fixtures.keys, (auth) => auth.slice(0, 2));
  await assert.rejects(checkExchange(altered), /found 2/);
});

test("refuses one holder's approval counted twice", async () => {
  const altered = withAuth(fixtures.keys, ([a, b]) => [a!, b!, b!]);
  await assert.rejects(checkExchange(altered), /did not approve/);
});

test("refuses signatures made for another network", async () => {
  const altered = evidence(fixtures.keys);
  altered.deployment.networkPassphrase = "Public Global Stellar Network ; September 2015";
  await assert.rejects(checkExchange(altered), /does not match/);
});

test("refuses another contract", async () => {
  const altered = evidence(fixtures.keys);
  altered.deployment.contractId =
    "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
  await assert.rejects(checkExchange(altered), /another contract/);
});

test("refuses a passkey account running other code, or another key", async () => {
  const [address, account] = [...evidence(fixtures.passkey).passkeys][0]!;
  const otherCode = evidence(fixtures.passkey);
  otherCode.passkeys.set(address, { ...account, wasmHash: "00".repeat(32) });
  await assert.rejects(checkExchange(otherCode), /not a passkey account/);

  const otherKey = evidence(fixtures.passkey);
  const publicKey = (await crypto.subtle.exportKey(
    "raw",
    (
      await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
        "sign",
        "verify",
      ])
    ).publicKey,
  )) as ArrayBuffer;
  otherKey.passkeys.set(address, {
    ...account,
    publicKey: new Uint8Array(publicKey),
  });
  await assert.rejects(checkExchange(otherKey), /passkey signature .* does not match/);
});
