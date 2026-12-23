/** Building, reading, collecting and passing around approvals. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, Networks, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  approvalPayload,
  decodeEntry,
  encodeEntry,
  readApproval,
  signApproval,
  unsignedApproval,
  type Move,
} from "../src/core/approval.ts";
import { takesFor, type Board, type Rotation } from "../src/core/board.ts";
import { addApproval, isComplete, matchApproval } from "../src/core/collect.ts";
import {
  approvalCode,
  parseRequest,
  readApprovalCode,
  requestFragment,
} from "../src/core/links.ts";
import { checkSignature } from "../src/core/verify.ts";

const contractId = StrKey.encodeContract(new Uint8Array(32) as never);
const keys = [Keypair.random(), Keypair.random(), Keypair.random()];
const board: Board = {
  round: 4,
  bookings: keys.map((key, i) => ({
    group: ["Brass", "Choir", "Strings"][i]!,
    holder: key.publicKey(),
    slot: ["18:00", "19:30", "21:00"][i]!,
  })),
};
const context = { contractId, boardId: 9, board, latestLedger: 100 };

function approval(seat: number, rotation: Rotation = 1, change: Partial<Move> = {}) {
  const move = {
    board: 9,
    round: 4,
    give: board.bookings[seat]!.slot,
    take: takesFor(board, rotation)[seat]!,
    ...change,
  };
  return unsignedApproval(contractId, keys[seat]!.publicKey(), move, 200);
}

test("the two rotations move every group, in opposite directions", () => {
  assert.deepEqual(takesFor(board, 1), ["19:30", "21:00", "18:00"]);
  assert.deepEqual(takesFor(board, 2), ["21:00", "18:00", "19:30"]);
});

test("a signed approval survives encoding and says exactly one move", async () => {
  const signed = await signApproval(approval(0), keys[0]!, Networks.TESTNET);
  const copy = decodeEntry(encodeEntry(signed));
  assert.deepEqual(readApproval(copy, contractId), {
    holder: keys[0]!.publicKey(),
    expiresAtLedger: 200,
    board: 9,
    round: 4,
    give: "18:00",
    take: "19:30",
  });
  assert.equal(approvalPayload(copy, Networks.TESTNET).length, 32);
});

test("a key other than the holder's cannot sign for the holder", async () => {
  // The SDK will sign with any key; the checker must notice whose it was.
  const entry = await signApproval(approval(0), keys[1]!, Networks.TESTNET);
  const deployment = {
    contractId,
    passkeyWasmHash: "",
    networkPassphrase: Networks.TESTNET,
  };
  await assert.rejects(
    checkSignature(entry, keys[0]!.publicKey(), { deployment, passkeys: new Map() }),
    /does not match/,
  );
});

test("the fee payer's own signature is not a holder's approval", () => {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: approval(0).rootInvocation,
  });
  assert.throws(() => readApproval(entry), /fee payer/);
});

test("an approval for another contract is refused", () => {
  const other = StrKey.encodeContract(new Uint8Array(32).fill(1) as never);
  assert.throws(() => readApproval(approval(0), other), /another contract/);
});

test("collecting fills each seat once and needs all three", () => {
  let held = addApproval([], matchApproval(approval(1), context));
  held = addApproval(held, matchApproval(approval(1), context));
  assert.equal(held.length, 1);
  held = addApproval(held, matchApproval(approval(0), context));
  assert.equal(isComplete(held), false);
  held = addApproval(held, matchApproval(approval(2), context));
  assert.equal(isComplete(held), true);
  assert.deepEqual(
    held.map((item) => item.seat),
    [0, 1, 2],
  );
});

test("approvals that disagree about the direction are not mixed", () => {
  const held = addApproval([], matchApproval(approval(0, 1), context));
  assert.throws(
    () => addApproval(held, matchApproval(approval(1, 2), context)),
    /other way round/,
  );
});

test("an approval that does not fit the board is refused with the reason", () => {
  const match = (change: Partial<Move>) => () =>
    matchApproval(approval(0, 1, change), context);
  assert.throws(match({ board: 8 }), /board 8/);
  assert.throws(match({ round: 3 }), /earlier set of bookings/);
  assert.throws(match({ give: "19:30" }), /does not hold/);
  assert.throws(match({ take: "18:00" }), /not another group's/);
  assert.throws(match({ take: "23:00" }), /not another group's/);
  assert.throws(
    () => matchApproval(approval(0), { ...context, latestLedger: 200 }),
    /expired/,
  );
  const stranger = unsignedApproval(
    contractId,
    Keypair.random().publicKey(),
    { board: 9, round: 4, give: "18:00", take: "19:30" },
    200,
  );
  assert.throws(() => matchApproval(stranger, context), /holds no booking/);
});

test("request links and approval codes round-trip", () => {
  const request = { board: 12, round: 3, rotation: 2 as const };
  assert.equal(requestFragment(request), "#approve=12.3.2");
  assert.deepEqual(parseRequest("12.3.2"), request);
  assert.equal(parseRequest("12.3.3"), null);
  assert.equal(parseRequest("12.3"), null);

  const entry = approval(0);
  const code = approvalCode(entry);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  for (const text of [code, ` http://localhost:4303/#add=${code}\n`]) {
    assert.equal(encodeEntry(readApprovalCode(text)), encodeEntry(entry));
  }
  assert.throws(() => readApprovalCode("hello"), /not an approval code/);
});
