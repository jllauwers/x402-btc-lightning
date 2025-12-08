/**
 * Lightning provider interface shared by backends (LND, LNbits, CLN, ...).
 */

/**
 * @typedef {Object} LightningInvoiceStatus
 * @property {boolean} settled
 * @property {string} amountSats            // integer string
 * @property {string} [network]
 * @property {string} [description]
 * @property {string} [paymentHash]
 * @property {any} [rawDecode]              // raw decodePayReq response
 * @property {any} [rawInvoice]             // raw LookupInvoice response
 */

/**
 * @typedef {Object} LightningProvider
 * @property {(bolt11: string) => Promise<LightningInvoiceStatus>} decodeInvoice
 *   Decode a BOLT11 invoice, return basic info (amount, payment hash, etc).
 *
 * @property {(bolt11: string) => Promise<LightningInvoiceStatus>} getInvoiceStatus
 *   Check whether a BOLT11 invoice is settled. May internally call decode + lookup.
 */

export {};
