# What this server does

It sells HTTP resources over Bitcoin Lightning with the official x402 scheme `exact` on `lnbtc`, x402 version 2. The
message format and the checks are specified upstream, in `x402-foundation/x402`:

- `specs/schemes/exact/scheme_exact_lnbtc.md` ("the scheme" below)
- `specs/transports-v2/http.md`
- `specs/x402-specification-v2.md`

This file describes only what is specific to this server.

**Goal:** a client that knows only the URL gets a 402 with a Lightning invoice, pays it, sends back the preimage, and
gets the resource. Each payment can be used at most once, also when the server restarts in between.

## Flow

1. The client sends `GET /examples/lightning`.
2. The server hashes the request, lets its LND node make a fresh invoice for that hash, and answers 402. The terms
   are in the `PAYMENT-REQUIRED` header.
3. The client pays the invoice. Its wallet receives the preimage, the proof of payment.
4. The client repeats the same request with the terms and the preimage in the `PAYMENT-SIGNATURE` header.
5. The server checks the proof itself, without asking the node, and records the payment as used.
6. The server answers 200 with the resource. The receipt is in the `PAYMENT-RESPONSE` header.

The facilitator, the part of x402 that checks payments, runs inside this server. There is no separate service.

## Who does what

| Part | By |
|---|---|
| Headers, matching terms, order of events | `@x402/core` and `@x402/express` |
| Request hash, invoice and preimage checks | The official Lightning package, in `vendor/` until it is released |
| Creating invoices | `src/lnd.mjs` |
| Record of used payments | `src/replay-store.mjs` |
| Settings | `src/config.mjs` |
| What is for sale | `PAID_ROUTES` in `src/setup-app.mjs` |

## Terms of the demos

`GET /examples/lightning` and `GET /examples/lightning-2` cost 1000 satoshis each, 1,000,000 millisatoshis in the
messages. The invoice is valid for 300 seconds. A payment is valid for the exact URL, query included. No request
headers are bound, because none changes the answer: the server ignores the ones that ask for changes only.

## When something goes wrong

Every 402 has its reason in the body, as `{"error": "..."}`. With new terms it is also in `PAYMENT-REQUIRED`, without
them in `PAYMENT-RESPONSE`.

| Case | Answer | Payment used up? |
|---|---|---|
| Wrong proof, or an invoice this node did not sign | 402 with a reason from the scheme | no |
| Payment used before, or one of several at the same time | 402 `duplicate_settlement` | it already was |
| Payment for another route or query | 402 `No matching payment requirements` and a new invoice | no |
| Any method but `GET` on a paid route | 405 | no |
| Payment shown more than 60 seconds after the invoice expired | 402 `invalid_exact_lnbtc_invoice_expired` | no, but the money is gone |
| The record of used payments cannot be written | 402 `exact_lnbtc_replay_store_unavailable`. The client can send the same payment again | no |
| The node is down or refuses us, no payment sent | 500. The reason is in the log | - |
| The node is down, valid payment sent | 200: the node is not needed | yes |
| The node is on another network, or is not `LND_NODE_PUBKEY` | 500. The invoice is never handed out | - |
| The route fails, or the connection breaks, after the payment is recorded | The route's own error, with a receipt if it answers | yes, and there is no refund |

Changing a price, the node or `PUBLIC_ORIGIN` makes invoices that are paid but not yet used worthless.

A receipt says that the payment was accepted, not that the route worked: a client must also look at the status.

After a 402 **without** a new invoice, a client should look at the reason before it pays again.

## Security

- **The node belongs to this server alone.** Whoever else can create invoices with the same node key can pay
  themselves and use that proof here.
- **The macaroon is a secret, even with one permission.** `AddInvoice` lets the caller choose the preimage.
- **The preimage is bearer proof.** It shows that the invoice was paid, not by whom. Use HTTPS.
- **A payment counts as soon as the client has the preimage.** In rare cases the node can still fail to collect it.
  The seller carries that risk, as the scheme intends.
- **Every unpaid request creates an invoice.** Limit requests per visitor in a proxy in front. The README has an
  example.
- **The record must survive.** Without that file, recent payments can be used again. Servers that sell for the
  same node must share one record: this one is a file, so that means one machine.

## Settings

The server does not start when a setting is missing or malformed.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Port of this server |
| `LISTEN_HOST` | `127.0.0.1` | Address it listens on. By default only this machine can reach it, so that nobody can go around the proxy |
| `PUBLIC_ORIGIN` | required | Address clients use, such as `https://api.example.com`, without a path |
| `LIGHTNING_NETWORK` | required | `testnet`, `signet` (also for Mutinynet), `regtest` or `mainnet` |
| `MAINNET_AT_MY_OWN_RISK` | none | Must be `yes` for `mainnet`, or the server does not start. Read "Mainnet" in the README first |
| `LND_REST_URL` | required | Address of LND's REST API. Must be `https://`, or `http://` on this machine only |
| `LND_MACAROON_HEX` | required | Macaroon in hex |
| `LND_NODE_PUBKEY` | required | The node's public key: `identity_pubkey` in `lncli getinfo` |
| `REPLAY_DB_PATH` | `data/replay.db` | The record of used payments. Must be a file, not SQLite's memory |

The scheme defines ids for mainnet and testnet only. For signet and regtest this server uses ids that follow the same
rule and that other x402 Lightning tools use too: see `src/config.mjs`.

Create the macaroon with `lncli bakemacaroon uri:/lnrpc.Lightning/AddInvoice`. It can create invoices and nothing
else.

LND's certificate is self-signed by default. Let Node.js trust it with `NODE_EXTRA_CA_CERTS=<path to tls.cert>`. Set
that in the shell: Node.js reads it before it reads `.env`. Do not turn certificate checks off.
