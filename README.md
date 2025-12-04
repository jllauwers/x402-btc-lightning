# x402-btc-lightning

Fresh project skeleton for an HTTP/x402 implementation over Bitcoin Lightning.

This repo is intentionally minimal:
- Single Node.js + Express service (no monorepo).
- `src/x402/` is where protocol logic will live.
- `src/lightning/` is where Lightning integration will live.
- `src/plugins/` is where backend plugins/adapters can be added.

You'll copy-paste the real implementation into these files as we evolve the design together.
