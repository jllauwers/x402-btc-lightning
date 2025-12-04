# Backend adapters

Put backend-specific code here, e.g.:

- `lnd.mjs`
- `lnbits.mjs`
- `cln.mjs`

Each backend should export a function like:

```js
export async function createLightningBackend(config) {
  return {
    decodeInvoice: async (bolt11) => ({ /* ... */ }),
    getInvoiceStatus: async (bolt11) => ({ /* ... */ })
  };
}
```
