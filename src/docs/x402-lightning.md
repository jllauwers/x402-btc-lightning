x402 "exact" scheme for Bitcoin Lightning

Overview
--------
This document describes the exact/btc_lightning implementation used in this project.

It acts as a language-neutral spec for how the server expects and validates Lightning payments via HTTP 402 and the X-PAYMENT header.

Core Concepts
-------------
- HTTP 402 used as the payment challenge.
- Client retries with X-PAYMENT header.
- Lightning BOLT11 invoices as proof of payment.
- Replay protection via payment hash.
- Expiry enforcement via invoice timestamp + expiry.
- Exact amount enforcement via maxAmountRequired.

PaymentRequirements (402 Response)
----------------------------------
Example:

{
  "x402Version": 1,
  "accepts": [
    {
      "scheme": "exact",
      "network": "btc-lightning-signet",
      "maxAmountRequired": "1000",
      "resource": "/examples/lightning",
      "description": "Lightning-powered random number demo (payment #1)",
      "mimeType": "application/json",
      "payTo": "lightning:lnd-node",
      "asset": "BTC"
    }
  ]
}

Fields:
- scheme: always "exact"
- network: e.g. btc-lightning-signet
- maxAmountRequired: amount in sats as string
- resource: logical protected resource
- description: human-readable label
- mimeType: response type
- payTo: informational recipient hint
- asset: BTC

PaymentPayload (X-PAYMENT Header)
---------------------------------
Example:

{
  "x402Version": 1,
  "scheme": "exact",
  "network": "btc-lightning-signet",
  "payload": {
    "bolt11": "lnbc10u1p...",
    "invoiceId": null
  }
}

Rules:
- scheme must be "exact"
- network must match PaymentRequirements.network
- bolt11 is mandatory

HTTP Flow
---------
1. Client requests resource with no X-PAYMENT.
2. Server replies 402 + PaymentRequirements.
3. Client creates & pays Lightning invoice.
4. Client retries request with X-PAYMENT.
5. Server verifies:
   - Correct scheme + network
   - Sufficient amount
   - Invoice not expired
   - Invoice settled
   - Payment hash not reused
6. Server returns 200 with protected data.

Validation Rules
----------------
Verify Phase:
- invalid_bolt11
- wrong_network
- insufficient_funds
- invoice_expired

Settle Phase:
- payment_not_settled

Replay Protection:
- payment_already_used
- missing_payment_hash

Environment Variables
---------------------
PORT=8080
LIGHTNING_BACKEND=lnd
LND_REST_URL=https://127.0.0.1:8080
LND_MACAROON_HEX=...
LIGHTNING_INVOICE_MAX_SKEW_SECONDS=300
X402_REPLAY_STORE=memory

Demo Endpoints
--------------
/examples/lightning
  - Requires payment #1

/examples/lightning-2
  - Requires distinct payment #2
