# x402-btc-lightning

A small server that charges for HTTP requests over Bitcoin Lightning, with your own LND node and nobody in between
holding the money. It speaks the official x402 format: scheme `exact` on `lnbtc`, x402 version 2.

A client asks for a paid URL, gets a 402 with a Lightning invoice, pays it, and repeats the request with the
preimage as proof. Each payment can be used at most once. It is recorded as used just before the route runs, so if the
route then fails or the connection breaks, the client has paid without getting the answer. There is no refund.
[src/docs/x402-lightning.md](src/docs/x402-lightning.md) describes what the server does, including when something goes
wrong.

**Experimental.** Made for test networks, and refuses real money unless you [ask for it](#mainnet). The official
Lightning package is not released yet: this repository carries a build of the open pull request, see
[vendor/](vendor/README.md).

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
import { fetch402 } from "@getalby/lightning-tools/402";

const wallet = { payInvoice: async ({ invoice }) => ({ preimage: await payWithYourWallet(invoice) }) };
const res = await fetch402("http://localhost:8080/examples/lightning", {}, { wallet, maxAmount: 1000 });
```

`maxAmount` is the most it may pay, in satoshis. Always set it: the price comes from the server. Routing fees come on
top, so limit those in your wallet.

Alby's library knows signet (also Mutinynet, where we tested it) and testnet, but not regtest. There, use the official
`@x402/core` client, which pays in BTC only when told to: see `regtest/run.mjs`.

A browser gets a page that says payment is required. There is no payment page, and scripts on other websites cannot call
the paid routes.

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

## Mainnet

**Experimental, at your own risk.** The software comes as it is, without warranty or liability: see [LICENSE](LICENSE). It
has never been run with real money by its authors, and the Lightning package in `vendor/` has not been approved by the
x402 maintainers. Try everything on a test network first. To take real money, set both:

```sh
LIGHTNING_NETWORK=mainnet
MAINNET_AT_MY_OWN_RISK=yes
```

If you do:
- Use a separate LND node that only this server uses, with a small balance. It is a hot wallet.
- Keep prices low. There are no refunds, also not when your route fails after the payment.
- Use HTTPS, and keep the record of used payments (`REPLAY_DB_PATH`) on a disk that survives restarts.
- Selling for real money has legal and tax rules of its own. Those are yours to check.

## Deploy with Docker

The image is Node.js on Alpine, runs without root, and holds only the server and its packages. Fill in `.env` first,
with an `LND_REST_URL` that works from inside the container, where `127.0.0.1` is the container itself. LND must listen on
that address (`restlisten`), and its certificate must contain that name (`tlsextradomain`, then delete `tls.cert` and
`tls.key` and restart LND to make a new one).

```sh
docker build -t x402-btc-lightning .
docker run -d --name x402 --init --restart unless-stopped --read-only \
  --cap-drop ALL --security-opt no-new-privileges \
  --env-file .env -e PORT=8080 -e LISTEN_HOST=0.0.0.0 -e REPLAY_DB_PATH=/data/replay.db -v x402-payments:/data \
  -e NODE_EXTRA_CA_CERTS=/run/lnd.cert -v /path/to/lnd/tls.cert:/run/lnd.cert:ro \
  -p 127.0.0.1:8080:8080 x402-btc-lightning
```

Keep the volume `x402-payments`: it holds the record of used payments. Put the proxy from the previous section in front.

## Test

| Command | What it needs | What it does |
|---|---|---|
| `pnpm exec vitest run` | nothing | Tests everything against a fake node |
| `node regtest/run.mjs` | Docker | Pays between two real LND nodes on a private network. Cleans up after itself |
| `node mutinynet/run.mjs` | Docker, internet, test coins | Sells on the public test network [Mutinynet](https://faucet.mutinynet.com) to Alby's client, and leaves the shop open |

About Mutinynet:
- The first run downloads the whole chain, which can take hours. You can stop the script: the nodes go on, and the next
  run continues where it was. It tells you when and where to send the test coins.
- The wallets have no password or seed, so use them for worthless test coins only.
- Bitcoin there is a [modified version of Bitcoin Core](https://github.com/benthecarman/bitcoin/releases) with a block
  every 30 seconds. `mutinynet/Dockerfile` checks the download against a fixed checksum.

```sh
docker compose -f mutinynet/compose.yml stop       # pause
docker compose -f mutinynet/compose.yml down -v    # remove the nodes, the chain and the wallets
```

## Licence

Copyright 2025-2026 NewVanguard Technologies. Apache License 2.0, see [LICENSE](LICENSE). The file in `vendor/` is
copyright of the x402 Foundation, under the same licence: see [vendor/](vendor/README.md).
