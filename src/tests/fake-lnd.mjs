import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { secp256k1 } from "@noble/curves/secp256k1";
import { bech32, utils } from "@scure/base";

const sha256 = bytes => createHash("sha256").update(bytes).digest();

/** Number as base-32 digits, filled up to `length`. */
function digits(number, length = 0) {
  const words = [];
  for (let n = number; n > 0; n = Math.floor(n / 32)) words.unshift(n % 32);
  while (words.length < length) words.unshift(0);
  return words;
}

const field = (tag, words) => [tag, words.length >> 5, words.length & 31, ...words];

/** Make a BOLT11 invoice, really signed. The fields are the ones the x402 Lightning scheme checks. */
function signInvoice({ key, currency, amountMsat, descriptionHash, expirySeconds, createdAt, paymentHash }) {
  const prefix = `ln${currency}${BigInt(amountMsat) * 10n}p`;
  const data = [
    ...digits(createdAt, 7),
    ...field(1, bech32.toWords(paymentHash)),
    ...field(16, bech32.toWords(randomBytes(32))),
    ...field(23, bech32.toWords(descriptionHash)),
    ...field(6, digits(expirySeconds))
  ];
  const signed = Buffer.concat([Buffer.from(prefix), Buffer.from(utils.convertRadix2(data, 5, 8, true))]);
  const signature = secp256k1.sign(sha256(signed), key);
  const bytes = Uint8Array.from([...signature.toCompactRawBytes(), signature.recovery]);
  return bech32.encode(prefix, [...data, ...bech32.toWords(bytes)], false);
}

/**
 * A node that answers like LND's REST API, with a throwaway key. Set its fields to make it misbehave.
 */
export async function startFakeLnd() {
  const preimages = new Map(); // by invoice
  const lnd = {
    key: secp256k1.utils.randomPrivateKey(),
    currency: "tbs",
    answer: null, // (req, res) => void: replaces the normal answer
    requests: [],

    /** Pay like a client's wallet: give an invoice, get the preimage. */
    pay: invoice => preimages.get(invoice)
  };
  lnd.pubkey = Buffer.from(secp256k1.getPublicKey(lnd.key, true)).toString("hex");

  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    lnd.requests.push({ method: req.method, url: req.url, headers: req.headers, body });
    if (lnd.answer) return lnd.answer(req, res);

    const { value_msat, description_hash, expiry } = JSON.parse(body);
    const preimage = randomBytes(32);
    const payment_request = signInvoice({
      key: lnd.key,
      currency: lnd.currency,
      amountMsat: value_msat,
      descriptionHash: Buffer.from(description_hash, "base64"),
      expirySeconds: Number(expiry),
      createdAt: Math.floor(Date.now() / 1000),
      paymentHash: sha256(preimage)
    });
    preimages.set(payment_request, preimage.toString("hex"));
    res.end(JSON.stringify({ r_hash: sha256(preimage).toString("base64"), payment_request, add_index: "1" }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

  lnd.url = `http://127.0.0.1:${server.address().port}`;
  lnd.stop = () => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  };
  return lnd;
}
