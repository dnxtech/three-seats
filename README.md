**Demo video (2:57, narrated)**

https://github.com/user-attachments/assets/b0111017-85c4-47ce-827b-52cec1b8b6b2

[Download the MP4](docs/demo.mp4?raw=true)

# Three Seats

Three rehearsal groups approve their new slots in advance, then swap all three
bookings in one Stellar transaction. Nobody gives up a booking first.

## The problem

A rehearsal coordinator has to move three groups before tonight's practice, but
each group can only make the time another one holds. No two of them can trade,
and a group that releases its slot first may end up with nothing. A chain of
messages ("yes, if they move first") leaves everyone depending on whoever edits
the schedule.

Three Seats is for that coordinator and those groups. Each group signs exactly
one move, for example "give Tue 18:00, take Tue 19:30". The contract applies all
three moves together or none of them.

## What we know about the need

This is a narrow tool and we have no users yet. What we could check:

- Imperial College Union lets two societies swap room bookings and asks them to
  [keep written evidence of the agreement](https://imperialcollegeunion.freshdesk.com/support/solutions/articles/101000532135-ad-hoc-room-bookings-how-to);
  without it the original group stays responsible. A signed approval is such
  evidence, and it names the exact move.
- Not every venue allows swaps. Cambridge's
  [Faculty of Music](https://www.mus.cam.ac.uk/files/room_booking_policy.pdf) and
  [Boston University's College of Fine Arts](https://www.bu.edu/cfa/students/music/production-performance/recital-procedures/)
  forbid students from swapping. A venue would have to permit this.
- Three-way swapping is not new.
  [Clepsy](https://clepsy.cc/help/shift-swaps/) already rotates three residents'
  shifts after each accepts, and it also lets a chief execute a swap directly.
  Three Seats claims no priority. It differs in two narrow ways: the contract has
  no one who can move bookings without the holders, and anyone can check each
  holder's signed move against the public ledger.

## What it does

- **Sample board.** One click makes three throwaway group keys and books three
  slots. No wallet is needed.
- **Your own board.** Name three groups and three slots. Each group approves with
  a passkey, a Freighter wallet, a sample key, or a seat address someone sent
  you.
- **Approvals travel without a server.** The person running the board copies a
  request link. The holder opens it, reads their own move, signs, and sends back
  a link, a code or a file.
- **All or nothing.** With fewer than three matching approvals the network
  refuses the exchange and no booking changes.
- **Independent check.** Any confirmed exchange can be checked again from its
  transaction hash.

## Run it

Needs Node 22.12 or later.

```bash
npm ci --ignore-scripts && npm start
```

Open <http://localhost:4303>. The app talks to public Testnet; there is no
backend and no account to create.

### Try it in two minutes

1. Press **Set up the sample board**.
2. Approve as two of the groups, then press **Try it with only 2**. The network
   refuses, and the schedule does not change.
3. Approve as the third group and press **Swap three slots**. The three names
   move together, and the page checks the confirmed transaction.

To try a passkey, open **Your seat key**, create a passkey seat, copy its
address, and book a board where one group uses that address. A second browser
profile makes the pass-around realistic.

## Check an exchange yourself

```bash
npm run swap
```

runs a fresh exchange on Testnet in about a minute: two refused attempts, the
real one, and the check. To check the one recorded below, or any other:

```bash
npm run verify
```

```bash
npm run verify -- <transaction hash>
```

The web page does the same under **Check an exchange**.

### What the check matches

A success status, an event or the fee payer's signature proves nothing about the
groups. The check ([`src/core/verify.ts`](src/core/verify.ts)) instead:

1. reads the confirmed transaction envelope from Horizon and requires a single
   successful `swap` call on the recorded contract;
2. reads the bookings before and after it from the contract (`board_at`);
3. requires three authorization entries signed by the holders themselves, never
   by the transaction's own signer;
4. for each booking, requires that holder's entry to say `swap`, this board and
   round, **give the slot they held** and **take the slot they now hold**;
5. verifies each signature: Ed25519 for wallet and sample keys, P-256 for a
   passkey account whose code and public key it reads from the chain.

### After Testnet RPC forgets the transaction

RPC keeps transactions for about a week, so the check does not rely on it for
history. The envelope comes from Horizon, which keeps it until Testnet is reset,
and the bookings of every round stay in contract storage. The links below point
at Stellar Expert. If Testnet has been reset, `npm run deploy` rebuilds
everything and `npm run swap` makes new evidence.

## Deployment

<!-- deployment:start -->

Stellar Testnet, deployed 2026-12-23. Contract lifetime
is extended to ledger 8480758.

| What | ID or transaction |
| --- | --- |
| Booking contract | [`CDIGHZ6BXBKVQPVSX2HLAXCQDCAGOSIHBEAQKBGNFR44CLMAXDG4B5NU`](https://stellar.expert/explorer/testnet/contract/CDIGHZ6BXBKVQPVSX2HLAXCQDCAGOSIHBEAQKBGNFR44CLMAXDG4B5NU) |
| Contract creation | [`499963d91c208e4277c996d6a71c0596bd31e086bf92240f487d765cd5865bde`](https://stellar.expert/explorer/testnet/tx/499963d91c208e4277c996d6a71c0596bd31e086bf92240f487d765cd5865bde) |
| Passkey account code | `b2bfc9e085c0b4b2f49d734206b06a4e9e093fed7f266c12b30211303b903459` |
| Lifetime extension | [`5281d046870b7fea4926590cf4cf5b935692d4036908d69f8aa1be898c71493e`](https://stellar.expert/explorer/testnet/tx/5281d046870b7fea4926590cf4cf5b935692d4036908d69f8aa1be898c71493e) |
| Board 118737 opened | [`a06b367d6e56881b9c9e53306814ac210842590f8996e54c820eb7dc938689ac`](https://stellar.expert/explorer/testnet/tx/a06b367d6e56881b9c9e53306814ac210842590f8996e54c820eb7dc938689ac) |
| **Refused**: only two approvals | [`8b6edb767629cc3516b1d95cfdc0a26fb5daf415ffe017996ce9edc6144bec06`](https://stellar.expert/explorer/testnet/tx/8b6edb767629cc3516b1d95cfdc0a26fb5daf415ffe017996ce9edc6144bec06) |
| **Refused**: third approval names another slot | [`febca563ba6d47179c1f7537af76137d7a77f319e4eae48847a7cb72a9ae232b`](https://stellar.expert/explorer/testnet/tx/febca563ba6d47179c1f7537af76137d7a77f319e4eae48847a7cb72a9ae232b) |
| **Exchanged**: three approvals | [`cfbc8d2bc950bd758d61ebe0cc443487f889887ce10473e8889ced03e2355668`](https://stellar.expert/explorer/testnet/tx/cfbc8d2bc950bd758d61ebe0cc443487f889887ce10473e8889ced03e2355668) |

<!-- deployment:end -->

## How it uses Stellar

- **Soroban authorization.** `swap` calls `require_auth_for_args` for each
  holder with `(board, round, give, take)`. Each holder signs only their own
  entry; the person submitting pays the fee and gains no authority. The
  [contract](contracts/three-seats/src/lib.rs) has no administrator, upgrade or
  other way to change a booking.
- **One transaction.** All three moves are one contract call, so there is no
  state in which only some groups have moved.
- **Passkeys as accounts.** A small
  [account contract](contracts/passkey-account/src/lib.rs) verifies a WebAuthn
  assertion whose challenge is the hash of that one authorization, using
  Stellar's `secp256r1_verify`.

## Project layout

| Path | What is there |
| --- | --- |
| `contracts/` | The booking contract and the passkey account, with tests |
| `src/core/` | Approvals, links, chain access and the verifier |
| `src/web/` | The browser app, plain TypeScript |
| `src/cli/` | `npm run swap` and `npm run verify` |
| `scripts/` | Build, serve and deploy |
| `test/` | Unit, live Testnet and browser tests |

## Tests

```bash
cargo test --workspace
```

```bash
npm run lint && npm run typecheck && npm test
```

```bash
npm run test:live
```

```bash
npm run test:ui
```

The first two run offline; the verifier tests use two recorded Testnet
exchanges and altered copies of them. `test:live` and `test:ui` use public
Testnet. `test:ui` drives your installed Google Chrome, with Chrome's virtual
authenticator standing in for a passkey device.

## Redeploy

Needs Rust (see `rust-toolchain.toml`) and
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.

```bash
npm run deploy
```

It builds both contracts, deploys them with a new throwaway key, extends their
lifetime, runs one exchange with its two refusals, and rewrites
`deployment.json` and the table above.

## Limits

- The bookings are made-up. Nothing here reserves a room, and no venue is bound
  by what the contract says.
- Anyone can open a board with any names and addresses. The proof is that three
  keys approved three moves, not that those keys belong to real groups.
- An approval cannot be withdrawn. It stays usable for about a day, or until the
  board's bookings change.
- **Freighter support is not verified**: it has not been run against the real
  extension.
- Passkeys were tested with Chrome's virtual authenticator, not a physical
  device. A passkey made here works on `localhost` only, and the browser
  remembers which account is yours; clearing its data loses that link. There is
  no key recovery.
- A passkey approval from another computer means running the app there too:
  nothing is hosted.
- The check accepts an ordinary account only if its own key signed; accounts
  that delegate signing to other keys are not supported.
- Sample keys and the fee-paying key are stored in the browser. They are
  Testnet throwaways; do not reuse them.
- Exactly three groups and three slots. No matching, calendars or payments.

## License

[MIT](LICENSE)
