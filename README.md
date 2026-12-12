# x402-btc-lightning

A small server that charges for HTTP requests over Bitcoin Lightning, with your own LND node and nobody in between
holding the money. It speaks the official x402 format: scheme `exact` on `lnbtc`, x402 version 2.

A client asks for a paid URL, gets a 402 with a Lightning invoice, pays it, and repeats the request with the
preimage as proof. It gets the resource once. [src/docs/x402-lightning.md](src/docs/x402-lightning.md) describes
what the server does, including when something goes wrong.

**Prototype, for test networks only.** Mainnet is refused. The official Lightning package is not released yet: this
repository carries a build of the open pull request, see [vendor/](vendor/README.md).

## Run it

Needs Node.js 24.15 or later, pnpm, and an LND node that **only this server** uses to create invoices.

```sh
pnpm install
cp .env.example .env    # then fill in your own values
NODE_EXTRA_CA_CERTS=/path/to/lnd/tls.cert pnpm dev
curl -i localhost:8080/examples/lightning
```

## Pay for a request

With [Alby's library](https://github.com/getAlby/js-lightning-tools), version 10 or later, and any wallet that
returns the preimage:

```js
import { fetchWithX402 } from "@getalby/lightning-tools/402";

const wallet = { payInvoice: async ({ invoice }) => ({ preimage: await payWithYourWallet(invoice) }) };
const res = await fetchWithX402("http://localhost:8080/examples/lightning", {}, { wallet });
```

The official `@x402/core` client works too, but pays in BTC only when told to: see `regtest/run.mjs`.

## Charge for your own route

Add it to `PAID_ROUTES` in `src/setup-app.mjs`. Only `GET` is supported.

```js
"/report": {
  price: "250 sats",
  description: "Daily report",
  handler: async (req, res) => res.json({ report: "..." })
}
```

If the answer depends on a request header, such as `Accept` or `Authorization`, list that header in `boundHeaders` of
`httpTransportBinding`, in lowercase and alphabetical order. Otherwise one payment could buy a different answer.

## Put it on the internet

Use a proxy that handles HTTPS and limits requests per visitor: every unpaid request creates an invoice on your node.
The proxy must pass the original host, or no invoice can be made. For nginx:

```nginx
limit_req_zone $binary_remote_addr zone=x402:10m rate=30r/m;

server {
  listen 443 ssl;
  server_name api.example.com;
  ssl_certificate /path/to/certificate.pem;
  ssl_certificate_key /path/to/key.pem;

  location / {
    limit_req zone=x402 burst=10;
    limit_req_status 429;
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Set `PUBLIC_ORIGIN` to the public address, here `https://api.example.com`. The limit counts paid requests too, so leave
room for them. Do not exempt requests that carry a payment: a fake one still makes an invoice.

## Test

```sh
pnpm exec vitest run       # needs no node
node regtest/run.mjs       # needs Docker: two real LND nodes on a private network, no real coins
```

## Licence

Copyright 2025-2026 NewVanguard Technologies. Apache License 2.0, see [LICENSE](LICENSE). The file in `vendor/` is
copyright of the x402 Foundation, under the same licence: see [vendor/](vendor/README.md).
