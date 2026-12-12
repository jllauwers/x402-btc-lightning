/**
 * Minimal LND REST adapter: the node connection that the official x402 Lightning package asks for.
 *
 * LND's certificate is self-signed by default: start Node with NODE_EXTRA_CA_CERTS=<path to tls.cert>.
 */

const TIMEOUT_MS = 5000;

/** @param {{ LND_REST_URL: string, LND_MACAROON_HEX: string }} config */
export function createLnd({ LND_REST_URL, LND_MACAROON_HEX }) {
  return {
    /**
     * Create an invoice and return it as a BOLT11 string.
     *
     * @param {{ amountMsat: bigint, descriptionHash: string, expirySeconds: number }} invoice
     * @returns {Promise<string>}
     */
    async createInvoice({ amountMsat, descriptionHash, expirySeconds }) {
      let res;
      try {
        res = await fetch(`${LND_REST_URL}/v1/invoices`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Grpc-Metadata-macaroon": LND_MACAROON_HEX },
          body: JSON.stringify({
            value_msat: String(amountMsat),
            description_hash: Buffer.from(descriptionHash, "hex").toString("base64"),
            expiry: String(expirySeconds)
          }),
          redirect: "error", // a redirect would hand the macaroon to another address
          signal: AbortSignal.timeout(TIMEOUT_MS)
        });
        const reply = await res.json();
        if (res.ok) return reply.payment_request;
        console.error(`[lnd] refused to create an invoice (HTTP ${res.status}): ${reply.message}`);
      } catch (err) {
        // Only the code: the message can quote a malformed macaroon or a piece of the reply.
        const status = res ? ` (HTTP ${res.status})` : "";
        console.error(`[lnd] request failed${status}: ${err.cause?.code || err.name}`);
      }
      // The middleware can send this text to the client, so it says nothing about the node.
      throw new Error("lightning_unavailable");
    }
  };
}
