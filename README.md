# x402-btc-lightning

A prototype HTTP server that charges for a request over Bitcoin Lightning, using version 1 of the x402
protocol (HTTP 402). It is one Node.js + Express service with an LND node behind it.

A client asks for a paid URL, gets a 402 with a Lightning invoice, pays it, and sends the preimage back to get
the resource once. [src/docs/x402-lightning.md](src/docs/x402-lightning.md) specifies exactly how, including
the limits to know before you put it on the internet.

## Run it

Needs Node.js 22 or later, pnpm, and an LND node on signet.

```sh
pnpm install
cp .env.example .env    # then fill in the address and macaroon of your LND node
NODE_EXTRA_CA_CERTS=/path/to/lnd/tls.cert pnpm dev
curl -i localhost:8080/examples/lightning
```

## Pay for a request

Take `extra.invoice` from the 402, pay it with a wallet that shows the preimage, and send that back:

```sh
PREIMAGE=the_64_hex_characters_your_wallet_shows
PAYMENT=$(printf '{"x402Version":1,"scheme":"exact","network":"btc-lightning-signet","payload":{"preimage":"%s"}}' "$PREIMAGE" | base64 | tr -d '\n')
curl -i -H "X-PAYMENT: $PAYMENT" localhost:8080/examples/lightning
```

## Charge for your own route

Add the route in `src/setup-app.mjs`, next to the demos. `requirePayment()` answers for you until the request is
paid. It supports `GET` only, and the query string is not part of what is paid for.

```js
app.get("/report", async (req, res) => {
  const price = { ...DEMO_REQUIREMENTS, maxAmountRequired: "250", description: "Daily report" };
  if (!(await requirePayment(req, res, "/report", price))) return;
  res.json({ report: "..." });
});
```

## Test

Tests need no node: `pnpm exec vitest run`.
