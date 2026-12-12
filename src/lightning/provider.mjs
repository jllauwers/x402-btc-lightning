/**
 * Lightning provider interface shared by backends (LND, LNbits, CLN, ...).
 * Both methods throw when the backend cannot answer. An error never contains a credential or a preimage.
 */

/**
 * @typedef {Object} LightningInvoice
 * @property {string} memo
 * @property {string} amountSats            // invoice value, integer string
 * @property {boolean} settled              // true only when the money has arrived
 * @property {boolean} canceled             // true when the money will never arrive
 * @property {number} expiresAt             // Unix time in seconds
 */

/**
 * @typedef {Object} LightningProvider
 * @property {(invoice: { amountSats: string, memo: string, expirySeconds: number }) => Promise<string>} createInvoice
 *   Create an invoice and return it as a BOLT11 string.
 *
 * @property {(paymentHash: string) => Promise<LightningInvoice | null>} lookupInvoice
 *   Look up an invoice by payment hash (hex). Null when this node has no such invoice.
 */

export {};
