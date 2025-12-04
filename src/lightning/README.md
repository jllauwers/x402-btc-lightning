# Lightning integration

This folder will contain:

- The abstract `LightningProvider` interface
- Lightning-specific helpers around BOLT11, invoice status, etc.
- Any shared utilities needed by backends (LND, LNbits, etc.)

The actual backend implementations live under `src/plugins/backends/`.
