# x402 "exact" on Bitcoin Lightning, version 1

This is the specification of what this server does. It uses the x402 version 1 message format. The scheme is
this project's own: it is not the upstream `exact` on `lnbtc` scheme, which needs x402 version 2.

## Goal

A client that knows only the URL gets a 402 with a Lightning invoice, pays it, sends back the preimage, and
gets the resource exactly once.

## Flow

1. The client sends `GET /examples/lightning`.
2. The server creates a fresh invoice on its Lightning node and answers 402 with that invoice.
3. The client pays the invoice. Its wallet receives the preimage, the proof of payment.
4. The client repeats the request with the preimage in the `X-PAYMENT` header.
5. The server computes the payment hash (SHA-256 of the preimage), looks that invoice up on its node, checks
   it, and marks the payment hash as used.
6. The server answers 200 with the resource and an `X-PAYMENT-RESPONSE` header.

The demo endpoints are `GET /examples/lightning` and `GET /examples/lightning-2`. Each costs 1000 satoshis
and needs its own payment.

## Messages

### Payment requirements (body of a 402 or 400)

```json
{
  "x402Version": 1,
  "error": "missing_payment_header",
  "accepts": [
    {
      "scheme": "exact",
      "network": "btc-lightning-signet",
      "maxAmountRequired": "1000",
      "asset": "BTC",
      "payTo": "lightning:lnd-node",
      "resource": "http://localhost:8080/examples/lightning",
      "description": "Lightning-powered random number demo (payment #1)",
      "mimeType": "application/json",
      "maxTimeoutSeconds": 300,
      "extra": { "invoice": "lntbs10u1..." }
    }
  ]
}
```

All fields are always present.

| Field | Type | Meaning |
|---|---|---|
| `x402Version` | number | Always `1` |
| `error` | string | Why the request was refused: one of the codes under "Validation" |
| `scheme` | string | Always `exact` |
| `network` | string | `btc-lightning-signet` for the demos. Also known: `-mainnet`, `-testnet`, `-regtest` |
| `maxAmountRequired` | string | The price in satoshis. The invoice is for exactly this amount |
| `asset` | string | Always `BTC` |
| `payTo` | string | Informational. The invoice itself names the node to pay |
| `resource` | string | Absolute URL of the resource, without query string |
| `description`, `mimeType` | string | What is sold, and the type of the 200 response |
| `maxTimeoutSeconds` | number | Seconds to pay. Equal to the expiry of the invoice |
| `extra.invoice` | string | BOLT11 invoice, new in every response |

The memo of the invoice is `x402 GET <route path>`, for example `x402 GET /examples/lightning`. It ties the
payment to what is sold. The query string is not part of it.

### Payment (`X-PAYMENT` request header)

Base64-encoded JSON. Raw JSON is refused.

```json
{
  "x402Version": 1,
  "scheme": "exact",
  "network": "btc-lightning-signet",
  "payload": { "preimage": "<64 lowercase hex characters>" }
}
```

All fields are required. `scheme` and `network` repeat the values of the requirements. `preimage` is the
32-byte preimage that paying the invoice revealed.

### Receipt (`X-PAYMENT-RESPONSE` header of the 200)

Base64-encoded JSON.

```json
{
  "success": true,
  "transaction": "<payment hash, 64 lowercase hex characters>",
  "network": "btc-lightning-signet"
}
```

The version 1 text lists a `payer` field as required. It is left out here, because Lightning does not reveal
who paid. The upstream Lightning scheme leaves it out too.

## Validation

In this order. The first check that fails decides the answer. Every 402 and 400 carries a new invoice; the
503 of check 12 does not.

| # | Check | Error | Status |
|---|---|---|---|
| 1 | The `X-PAYMENT` header is present | `missing_payment_header` | 402 |
| 2 | It is base64-encoded JSON | `invalid_payload` | 400 |
| 3 | `x402Version` is `1` | `invalid_x402_version` | 400 |
| 4 | `scheme` and `network` are strings, `payload` is an object | `invalid_payload` | 400 |
| 5 | `scheme` is the one required | `unsupported_scheme` | 402 |
| 6 | `network` is the one required | `invalid_network` | 402 |
| 7 | `preimage` is 64 lowercase hex characters | `invalid_preimage` | 400 |
| 8 | Our node has an invoice with this payment hash | `unknown_payment` | 402 |
| 9 | Its memo is the memo of this resource | `wrong_resource` | 402 |
| 10 | Its value equals the price exactly | `wrong_amount` | 402 |
| 11 | Its state is not `CANCELED` | `payment_canceled` | 402 |
| 12 | Its state is `SETTLED` | `payment_not_settled` | 503 |
| 13 | Now is at most creation + expiry + `LIGHTNING_INVOICE_MAX_SKEW_SECONDS` | `payment_expired` | 402 |
| 14 | The payment hash was not used before. Checking and marking is one atomic step | `payment_already_used` | 402 |

Check 10 looks at the value of the invoice, not at the amount received. Lightning lets a payer send more; that
buys nothing extra.

Every answer of a paid route has `Cache-Control: no-store`, so that no proxy keeps a paid response.

Version 1 of the HTTP transport prescribes 400 for a malformed payment and 402 for one that fails a check.

## When something goes wrong

| Case | What happens |
|---|---|
| The node is down, does not answer within 5 seconds, or refuses our macaroon | 503 `{"error": "lightning_unavailable"}`. Nothing is marked as used: the same preimage works later, within the time of check 13 |
| The node is on another network than the requirements | The same 503, and the reason in the log. The invoice is never handed out |
| The client has the preimage but the node has not finished collecting | 503 `{"error": "payment_not_settled"}` with `Retry-After: 2`, and no new invoice, so that an automatic client does not pay twice. The client repeats the same request |
| The preimage is used again, here or on the other endpoint | 402 `payment_already_used` here, `wrong_resource` there |
| Two requests with the same preimage at once | One gets 200, the other 402 `payment_already_used` |
| The server fails, or the connection breaks, after check 14 | The payment is used and the client has not got the resource. There is no retry and no refund |
| The client hangs up before check 14 | Nothing is marked as used: the same preimage works later |
| The node could not collect the payment in the end | 402 `payment_canceled`. This is final: retrying does not help |
| The client sends `HEAD` | 405. Nothing is marked as used |
| The client pays after expiry | LND cancels an expired invoice, so the payment fails and the client keeps the money |
| The client pays in time but shows the preimage too late | 402 `payment_expired`. The money is gone; there is no refund |

## Security

- **The preimage is bearer proof.** It shows that the invoice was paid, not by whom. Whoever sends it first
  gets the resource, and every node that forwarded the payment has seen it. Use HTTPS in front of this server.
  The server does not log preimages or send them back.
- **Every unpaid request creates an invoice on the node.** That includes every refused payment. A public
  deployment needs rate limiting in front of this server. It is not built here.
- **The replay store is in memory.** It forgets everything on restart, and two server processes do not share
  it. After a restart, a used preimage works once more until check 13 stops it: for the demos, at most 600
  seconds after the invoice was created.
- **One node, one server.** The memo names the route, not the server. Two servers with the same routes on one
  node accept each other's payments, and so does this server for any invoice with the same memo and value that
  someone else with access to the node creates.
- **Behind a proxy** that handles HTTPS, `resource` says `http://`. It is informational: no check uses it.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Port of this server. LND's default REST port is the same |
| `LIGHTNING_BACKEND` | `lnd` | Only `lnd` exists. The server does not start with another value |
| `LND_REST_URL` | none, required | Address of LND's REST API, normally `https://` |
| `LND_MACAROON_HEX` | none, required | Macaroon in hex. Secret |
| `LIGHTNING_INVOICE_MAX_SKEW_SECONDS` | `300` | Extra seconds after expiry in which a preimage is accepted. The server does not start when this is not a number |
| `X402_REPLAY_STORE` | `memory` | Only `memory` exists. The server does not start with another value |

LND's certificate is self-signed by default. Let Node.js trust it with `NODE_EXTRA_CA_CERTS=<path to
tls.cert>`. Set that in the shell: Node.js reads it before it reads `.env`. Do not turn certificate checks off.

## LND permissions

| Call | Permission |
|---|---|
| `POST /v1/invoices` (create) | `invoices:write` |
| `GET /v1/invoice/{payment hash}` (look up) | `invoices:read` |

The stock `invoice.macaroon` has both, so it works. It also allows creating on-chain addresses and reading
on-chain data, so a custom macaroon is better:

```sh
lncli bakemacaroon uri:/lnrpc.Lightning/AddInvoice uri:/lnrpc.Lightning/LookupInvoice
```

This allows the two calls above and nothing else. The general `invoices:write` can also settle and cancel invoices.

Looking up an invoice returns its preimage, so whoever has this macaroon can use a payment of someone else before
they do. Treat it as a secret.
