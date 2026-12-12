// @x402/lnbtc from https://github.com/x402-foundation/x402/pull/3688, commit 7551629, not merged yet.
// Copyright 2026 x402 Foundation, Apache License 2.0: see LICENSE and NOTICE in this folder.
// Modified: built into one file, and the three ExactLnbtcScheme classes are exported under different names.
// Do not edit. See README.md in this folder.
// lnbtc/src/exact/server/scheme.ts
import { decodePaymentSignatureHeader } from "@x402/core/http";

// lnbtc/src/constants.ts
var SCHEME = "exact";
var ASSET = "BTC";
var ASSET_TRANSFER_METHOD = "bolt11";
var PAYMENT_FLOW = "upfront";
var CAIP_FAMILY = "lnbtc:*";
var LNBTC_MAINNET = "lnbtc:000000000019d6689c085ae165831e93";
var LNBTC_TESTNET = "lnbtc:000000000933ea01ad0ee984209779ba";
var LNBTC_NETWORKS = Object.freeze({
  [LNBTC_MAINNET]: "bc",
  [LNBTC_TESTNET]: "tb"
});
var DEFAULT_CLOCK_SKEW_SECONDS = 60;
var REPLAY_RETENTION_SECONDS = 3600;
var BINDING_DOMAIN_PREFIX = "x402:exact:lnbtc:bolt11:";
var HTTP_PROFILE = "http:1";
var MCP_PROFILE = "mcp:1";
var DYNAMIC_EXTRA_FIELDS = ["invoice"];
var Errors = {
  unsupportedScheme: "unsupported_scheme",
  networkMismatch: "network_mismatch",
  unsupportedNetwork: "unsupported_network",
  duplicateSettlement: "duplicate_settlement",
  asset: "invalid_exact_lnbtc_asset",
  amount: "invalid_exact_lnbtc_amount",
  amountMismatch: "invalid_exact_lnbtc_amount_mismatch",
  payToMismatch: "invalid_exact_lnbtc_pay_to_mismatch",
  payToMalformed: "invalid_exact_lnbtc_pay_to_malformed",
  maxTimeoutMismatch: "invalid_exact_lnbtc_max_timeout_mismatch",
  maxTimeout: "invalid_exact_lnbtc_max_timeout",
  extraMismatch: "invalid_exact_lnbtc_extra_mismatch",
  requestBinding: "invalid_exact_lnbtc_request_binding",
  requestMismatch: "invalid_exact_lnbtc_request_mismatch",
  assetTransferMethod: "invalid_exact_lnbtc_asset_transfer_method",
  paymentFlow: "invalid_exact_lnbtc_payment_flow",
  invoiceMissing: "invalid_exact_lnbtc_invoice_missing",
  invoiceDecodeFailed: "invalid_exact_lnbtc_invoice_decode_failed",
  invoiceDescription: "invalid_exact_lnbtc_invoice_description",
  invoiceRequestMismatch: "invalid_exact_lnbtc_invoice_request_mismatch",
  invoicePayeeMismatch: "invalid_exact_lnbtc_invoice_payee_mismatch",
  invoiceCurrencyMismatch: "invalid_exact_lnbtc_invoice_currency_mismatch",
  invoiceAmountMismatch: "invalid_exact_lnbtc_invoice_amount_mismatch",
  invoiceExpiryMismatch: "invalid_exact_lnbtc_invoice_expiry_mismatch",
  invoiceCreatedInFuture: "invalid_exact_lnbtc_invoice_created_in_future",
  invoiceExpired: "invalid_exact_lnbtc_invoice_expired",
  preimageMissing: "invalid_exact_lnbtc_preimage_missing",
  preimageMalformed: "invalid_exact_lnbtc_preimage_malformed",
  preimageLength: "invalid_exact_lnbtc_preimage_length",
  preimageHashMismatch: "invalid_exact_lnbtc_preimage_hash_mismatch",
  // Local client/server reasons (not facilitator responses).
  issuanceDenied: "exact_lnbtc_invoice_issuance_denied",
  payerInvoiceMismatch: "invalid_exact_lnbtc_payer_invoice_mismatch",
  payerPaymentHashMismatch: "invalid_exact_lnbtc_payer_payment_hash_mismatch",
  payerAmountMismatch: "invalid_exact_lnbtc_payer_amount_mismatch",
  paymentInFlight: "exact_lnbtc_payment_in_flight",
  paymentNotPaid: "exact_lnbtc_payment_not_paid",
  payerPreimageRequired: "invalid_exact_lnbtc_payer_preimage_required",
  payerPreimageMalformed: "invalid_exact_lnbtc_payer_preimage_malformed",
  payerPreimageHashMismatch: "invalid_exact_lnbtc_payer_preimage_hash_mismatch"
};
var LnbtcError = class extends Error {
  /**
   * Creates an error whose message is the stable reason.
   *
   * @param reason - Stable reason string from {@link Errors}
   */
  constructor(reason) {
    super(reason);
    this.reason = reason;
    this.name = "LnbtcError";
  }
  reason;
};

// lnbtc/src/validation.ts
import { secp256k1 as secp256k12 } from "@noble/curves/secp256k1";

// lnbtc/src/binding.ts
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";

// lnbtc/src/jcs.ts
function canonicalize(value) {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) throw new TypeError("JCS: non-finite number");
      return JSON.stringify(value);
    case "string":
      return serializeString(value);
    case "object":
      if (Array.isArray(value)) return serializeArray(value);
      return serializeObject(value);
    default:
      throw new TypeError(`JCS: unsupported value of type ${typeof value}`);
  }
}
function isWellFormed(value) {
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
}
function serializeString(value) {
  if (!isWellFormed(value)) throw new TypeError("JCS: invalid Unicode string");
  return JSON.stringify(value);
}
function serializeArray(value) {
  const items = [];
  for (let i = 0; i < value.length; i++) {
    if (!(i in value)) throw new TypeError("JCS: sparse array");
    items.push(canonicalize(value[i]));
  }
  return `[${items.join(",")}]`;
}
function serializeObject(value) {
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError("JCS: only plain objects are supported");
  }
  const keys = Object.keys(value).sort();
  const members = keys.map((key) => `${serializeString(key)}:${canonicalize(value[key])}`);
  return `{${members.join(",")}}`;
}

// lnbtc/src/binding.ts
var TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
var LOWER_TOKEN = /^[!#$%&'*+\-.^_`|~0-9a-z]+$/;
var HEX64 = /^[0-9a-f]{64}$/;
var URI_SYNTAX = /^[A-Za-z][A-Za-z0-9+.-]*:(?:[A-Za-z0-9\-._~:/?[\]@!$&'()*+,;=]|%[0-9A-Fa-f]{2})*$/;
var ABSENT_HASH = bytesToHex(sha256(Uint8Array.of(0)));
var EXCLUDED_METADATA = /* @__PURE__ */ new Set(["x402/payment", "progressToken"]);
function httpRequestBinding(input) {
  const params = { headers: [...input.boundHeaders] };
  validateHttpParams(params);
  if (typeof input.method !== "string" || !TOKEN.test(input.method)) fail();
  validateAbsoluteUri(input.url, true);
  if (input.body !== void 0 && !(input.body instanceof Uint8Array)) fail();
  const headers = params.headers.map((name) => ({
    name,
    valueHash: headerValueHash(input.getHeader(name))
  }));
  const binding = {
    domain: `${BINDING_DOMAIN_PREFIX}${HTTP_PROFILE}`,
    method: input.method,
    url: input.url,
    bodyHash: bytesToHex(sha256(input.body ?? new Uint8Array())),
    headers
  };
  return {
    requestHash: hashBinding(binding),
    requestBindingProfile: HTTP_PROFILE,
    requestBindingParams: params,
    resourceUrl: input.url
  };
}
function parseBindingExtra(extra) {
  const requestHash = extra?.requestHash;
  const profile = extra?.requestBindingProfile;
  const params = extra?.requestBindingParams;
  if (typeof requestHash !== "string" || !HEX64.test(requestHash)) fail();
  if (!isPlainObject(params)) fail();
  if (profile === HTTP_PROFILE) validateHttpParams(params);
  else if (profile === MCP_PROFILE) validateMcpParams(params);
  else fail();
  return {
    requestHash,
    requestBindingProfile: profile,
    requestBindingParams: params
  };
}
function bindingsEqual(a, b) {
  return a.requestHash === b.requestHash && a.requestBindingProfile === b.requestBindingProfile && jcs(a.requestBindingParams) === jcs(b.requestBindingParams);
}
function validateHttpParams(params) {
  if (Object.keys(params).length !== 1 || !Array.isArray(params.headers)) fail();
  validateSortedNames(params.headers, (name) => LOWER_TOKEN.test(name));
  if (params.headers.includes("payment-signature")) fail();
}
function validateMcpParams(params) {
  const keys = Object.keys(params).sort();
  if (keys.length !== 2 || keys[0] !== "metadata" || keys[1] !== "server") fail();
  if (typeof params.server !== "string") fail();
  validateAbsoluteUri(params.server, false);
  if (!Array.isArray(params.metadata)) fail();
  validateSortedNames(
    params.metadata,
    (name) => name.length > 0 && isWellFormed(name) && !EXCLUDED_METADATA.has(name)
  );
}
function validateSortedNames(names, valid) {
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (typeof name !== "string" || !valid(name)) fail();
    if (i > 0 && names[i - 1] >= name) fail();
  }
}
function validateAbsoluteUri(uri, httpOnly) {
  if (typeof uri !== "string" || !URI_SYNTAX.test(uri)) fail();
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    fail();
  }
  if (parsed.username || parsed.password || /^[a-z][a-z0-9+.-]*:\/\/[^/?]*@/i.test(uri)) fail();
  const isHttp = parsed.protocol === "http:" || parsed.protocol === "https:";
  if (httpOnly && !isHttp) fail();
  if (isHttp && (!/^https?:\/\/[^/?]/i.test(uri) || parsed.hostname === "")) fail();
}
function headerValueHash(value) {
  if (value === void 0 || Array.isArray(value) && value.length === 0) return ABSENT_HASH;
  const lines = typeof value === "string" ? [value] : value;
  const parts = lines.map((line) => {
    if (typeof line !== "string" || !/^[\t\x20-\x7e]*$/.test(line)) fail();
    return line.replace(/^[\t ]+|[\t ]+$/g, "");
  });
  return hashPresent(new TextEncoder().encode(parts.join(", ")));
}
function hashPresent(bytes) {
  const input = new Uint8Array(bytes.length + 1);
  input[0] = 1;
  input.set(bytes, 1);
  return bytesToHex(sha256(input));
}
function hashBinding(binding) {
  return bytesToHex(sha256(new TextEncoder().encode(jcs(binding))));
}
function jcs(value) {
  try {
    return canonicalize(value);
  } catch {
    fail();
  }
}
function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function fail() {
  throw new LnbtcError(Errors.requestBinding);
}

// lnbtc/src/bolt11.ts
import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 as sha2562 } from "@noble/hashes/sha2";
import { bytesToHex as bytesToHex2, hexToBytes } from "@noble/hashes/utils";
import { bech32, utils as scure } from "@scure/base";
var SIGNATURE_WORDS = 104;
var TIMESTAMP_WORDS = 7;
var DEFAULT_EXPIRY_SECONDS = 3600;
var MSAT_PER_BTC = 100000000000n;
var MULTIPLIERS = {
  m: 1000n,
  // milli: 1e-3 BTC = 1e8 msat
  u: 1000000n,
  n: 1000000000n,
  p: 1000000000000n
};
var TAG = { p: 1, s: 16, d: 13, h: 23, x: 6, n: 19, c: 24, features: 5 };
var FIXED_LENGTHS = /* @__PURE__ */ new Map([
  [TAG.p, 52],
  [TAG.s, 52],
  [TAG.h, 52],
  [TAG.n, 53]
]);
var SINGLETON_TAGS = /* @__PURE__ */ new Set([
  TAG.p,
  TAG.s,
  TAG.n,
  TAG.x,
  TAG.c,
  TAG.features
]);
var MINIMAL_TAGS = /* @__PURE__ */ new Set([TAG.x, TAG.c, TAG.features]);
function decodeInvoice(invoice) {
  if (typeof invoice !== "string" || invoice.length === 0) throw new Error("empty invoice");
  const { prefix, words } = bech32.decode(invoice, false);
  const { currency, amountMsat } = parseHrp(prefix);
  if (words.length < TIMESTAMP_WORDS + SIGNATURE_WORDS) throw new Error("invoice too short");
  const signed = words.slice(0, words.length - SIGNATURE_WORDS);
  const sigBytes = bech32.fromWords(words.slice(words.length - SIGNATURE_WORDS));
  const timestamp = wordsToNumber(signed.slice(0, TIMESTAMP_WORDS));
  const fields = parseTaggedFields(signed.slice(TIMESTAMP_WORDS));
  if (fields.paymentHash === void 0) throw new Error("invoice has no payment hash");
  if (!fields.hasPaymentSecret) throw new Error("invoice has no payment secret");
  const prefixBytes = new TextEncoder().encode(prefix);
  const dataBytes = Uint8Array.from(scure.convertRadix2(signed, 5, 8, true));
  const message = new Uint8Array(prefixBytes.length + dataBytes.length);
  message.set(prefixBytes);
  message.set(dataBytes, prefixBytes.length);
  return {
    currency,
    amountMsat,
    timestamp,
    expirySeconds: fields.expiry ?? DEFAULT_EXPIRY_SECONDS,
    paymentHash: fields.paymentHash,
    descriptionHashes: fields.descriptionHashes,
    inlineDescriptionCount: fields.inlineDescriptions,
    payee: verifySignature(sigBytes, sha2562(message), fields.payee),
    hasPayeeField: fields.payee !== void 0
  };
}
function parseHrp(prefix) {
  const match = /^ln([a-z]+?)([0-9]+)?([munp])?$/.exec(prefix);
  if (!match) throw new Error("invalid invoice prefix");
  const [, currency, digits, multiplier] = match;
  if (!digits) throw new Error("invoice has no amount");
  if (digits.length > 1 && digits.startsWith("0")) throw new Error("amount has leading zeros");
  const value = BigInt(digits);
  if (value === 0n) throw new Error("invoice amount is zero");
  const scaled = value * MSAT_PER_BTC;
  if (!multiplier) return { currency, amountMsat: scaled };
  const divisor = MULTIPLIERS[multiplier];
  if (scaled % divisor !== 0n) throw new Error("amount is not an integral millisatoshi");
  return { currency, amountMsat: scaled / divisor };
}
function parseTaggedFields(words) {
  const out = {
    hasPaymentSecret: false,
    descriptionHashes: [],
    inlineDescriptions: 0
  };
  const seen = /* @__PURE__ */ new Set();
  let i = 0;
  while (i < words.length) {
    if (i + 3 > words.length) throw new Error("truncated tagged field");
    const tag = words[i];
    const length = words[i + 1] * 32 + words[i + 2];
    const data = words.slice(i + 3, i + 3 + length);
    if (data.length !== length) throw new Error("truncated tagged field");
    i += 3 + length;
    const fixedLength = FIXED_LENGTHS.get(tag);
    if (fixedLength !== void 0 && length !== fixedLength) {
      throw new Error("tagged field has the wrong length");
    }
    if (SINGLETON_TAGS.has(tag)) {
      if (seen.has(tag)) throw new Error("duplicate tagged field");
      seen.add(tag);
    }
    if (MINIMAL_TAGS.has(tag) && data[0] === 0) throw new Error("non-minimal integer field");
    switch (tag) {
      case TAG.p:
        out.paymentHash = bytesToHex2(bech32.fromWords(data));
        break;
      case TAG.s:
        bech32.fromWords(data);
        out.hasPaymentSecret = true;
        break;
      case TAG.h:
        out.descriptionHashes.push(bytesToHex2(bech32.fromWords(data)));
        break;
      case TAG.d:
        out.inlineDescriptions += 1;
        break;
      case TAG.n:
        out.payee = bytesToHex2(bech32.fromWords(data));
        break;
      case TAG.x:
        out.expiry = wordsToNumber(data);
        break;
      default:
        break;
    }
  }
  return out;
}
function verifySignature(sigBytes, digest, payeeField) {
  const recovery = sigBytes[64];
  if (recovery > 3) throw new Error("invalid recovery id");
  const compact = sigBytes.subarray(0, 64);
  if (payeeField !== void 0) {
    const valid = secp256k1.verify(compact, digest, hexToBytes(payeeField), {
      lowS: true,
      format: "compact"
    });
    if (!valid) throw new Error("invalid invoice signature");
    return payeeField;
  }
  const signature = secp256k1.Signature.fromCompact(compact).addRecoveryBit(recovery);
  return signature.recoverPublicKey(digest).toHex(true);
}
function wordsToNumber(words) {
  let value = 0;
  for (const word of words) {
    value = value * 32 + word;
    if (!Number.isSafeInteger(value)) throw new Error("integer field too large");
  }
  return value;
}

// lnbtc/src/validation.ts
var POSITIVE_INTEGER = /^[1-9][0-9]*$/;
var COMPRESSED_PUBKEY = /^0[23][0-9a-f]{64}$/;
function reject(reason) {
  throw new LnbtcError(reason);
}
function validateCoreTerms(req, networks) {
  if (req.scheme !== SCHEME) reject(Errors.unsupportedScheme);
  if (!isSupportedNetwork(req.network, networks)) reject(Errors.unsupportedNetwork);
  if (req.asset !== ASSET) reject(Errors.asset);
  if (typeof req.amount !== "string" || !POSITIVE_INTEGER.test(req.amount)) reject(Errors.amount);
  if (!Number.isSafeInteger(req.maxTimeoutSeconds) || req.maxTimeoutSeconds <= 0) {
    reject(Errors.maxTimeout);
  }
  if (!isCompressedPubkey(req.payTo)) reject(Errors.payToMalformed);
}
function validateMethodAndFlow(extra) {
  const method = extra?.assetTransferMethod === void 0 ? ASSET_TRANSFER_METHOD : extra.assetTransferMethod;
  if (method !== ASSET_TRANSFER_METHOD) reject(Errors.assetTransferMethod);
  if (extra?.paymentFlow !== PAYMENT_FLOW) reject(Errors.paymentFlow);
}
function validateRequirements(req, networks) {
  validateCoreTerms(req, networks);
  validateMethodAndFlow(req.extra);
  return parseBindingExtra(req.extra);
}
function validateInvoice(invoice, req, expectedRequestHash, networks, options) {
  if (invoice === void 0 || invoice === null || invoice === "") reject(Errors.invoiceMissing);
  if (typeof invoice !== "string") reject(Errors.invoiceDecodeFailed);
  let decoded;
  try {
    decoded = decodeInvoice(invoice);
  } catch {
    reject(Errors.invoiceDecodeFailed);
  }
  if (decoded.descriptionHashes.length !== 1 || decoded.inlineDescriptionCount !== 0) {
    reject(Errors.invoiceDescription);
  }
  if (decoded.descriptionHashes[0] !== expectedRequestHash) reject(Errors.invoiceRequestMismatch);
  if (decoded.payee !== req.payTo) reject(Errors.invoicePayeeMismatch);
  if (decoded.currency !== networks[req.network]) reject(Errors.invoiceCurrencyMismatch);
  if (decoded.amountMsat !== BigInt(req.amount)) reject(Errors.invoiceAmountMismatch);
  if (decoded.expirySeconds !== req.maxTimeoutSeconds) reject(Errors.invoiceExpiryMismatch);
  if (decoded.timestamp > options.now + options.skew) reject(Errors.invoiceCreatedInFuture);
  return decoded;
}
function checkExpiry(invoice, options, policy) {
  const end = invoice.timestamp + invoice.expirySeconds;
  const expired = policy === "settlement" ? options.now > end + options.skew : options.now > end;
  if (expired) reject(Errors.invoiceExpired);
}
function isSupportedNetwork(network, networks) {
  return typeof network === "string" && Object.prototype.hasOwnProperty.call(networks, network);
}
function validateSkew(skew) {
  if (!Number.isSafeInteger(skew) || skew < 0) {
    throw new RangeError("clock skew must be a non-negative integer number of seconds");
  }
}
function isCompressedPubkey(value) {
  if (typeof value !== "string" || !COMPRESSED_PUBKEY.test(value)) return false;
  try {
    secp256k12.ProjectivePoint.fromHex(value).assertValidity();
    return true;
  } catch {
    return false;
  }
}
function unixNow() {
  return Math.floor(Date.now() / 1e3);
}

// lnbtc/src/exact/server/scheme.ts
var SATS_PRICE = /^([0-9]+)(?:\.([0-9]+))? sats?$/;
var ExactLnbtcScheme = class {
  scheme = SCHEME;
  defaultAssetTransferMethod = ASSET_TRANSFER_METHOD;
  paymentFlows = {
    [ASSET_TRANSFER_METHOD]: { supported: [PAYMENT_FLOW], default: PAYMENT_FLOW }
  };
  dynamicExtraFields = DYNAMIC_EXTRA_FIELDS;
  options;
  skew;
  clock;
  networks;
  moneyParsers = [];
  // One binding per PaymentRequired response, shared by the hook's per-accept calls.
  bindings = /* @__PURE__ */ new WeakMap();
  /**
   * Creates the server scheme.
   *
   * @param options - Receiver adapter, request binding, and issuance policy
   */
  constructor(options) {
    const skew = options.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS;
    validateSkew(skew);
    this.options = options;
    this.skew = skew;
    this.clock = options.clock ?? unixNow;
    this.networks = options.networks ?? LNBTC_NETWORKS;
  }
  /**
   * Registers a conversion for prices other than explicit millisatoshis or
   * `"N sat(s)"`, such as dollar prices. Parsers receive the raw price.
   *
   * @param parser - Conversion returning a BTC AssetAmount in msat, or null
   * @returns This scheme, for chaining
   */
  registerMoneyParser(parser) {
    this.moneyParsers.push(parser);
    return this;
  }
  /**
   * Converts a price to a BTC amount in millisatoshis.
   *
   * @param price - `{ asset: "BTC", amount: "<msat>" }`, `"21 sats"`, or a registered form
   * @param network - Network identifier
   * @returns The amount in millisatoshis
   */
  async parsePrice(price, network) {
    if (!isSupportedNetwork(network, this.networks)) reject(Errors.unsupportedNetwork);
    let result = null;
    if (typeof price === "object" && price !== null) {
      result = price;
    } else if (typeof price === "string" && SATS_PRICE.test(price)) {
      result = { asset: ASSET, amount: satsToMsat(price) };
    } else {
      for (const parser of this.moneyParsers) {
        result = await parser(price, network);
        if (result) break;
      }
    }
    if (!result) {
      throw new Error(
        `Unsupported lnbtc price ${JSON.stringify(price)}: use an explicit AssetAmount { asset: "BTC", amount: "<millisatoshis>" } or register a money parser`
      );
    }
    if (result.asset !== ASSET) reject(Errors.asset);
    if (typeof result.amount !== "string" || !/^[1-9][0-9]*$/.test(result.amount)) {
      reject(Errors.amount);
    }
    return { asset: ASSET, amount: result.amount };
  }
  /**
   * Sets the transfer method and payment flow. The request binding and invoice
   * are added per request in {@link enrichPaymentRequiredResponse}.
   *
   * @param requirements - Base requirements
   * @param _supportedKind - Facilitator supported kind
   * @param _facilitatorExtensions - Facilitator extensions
   * @returns The requirements with method and flow set
   */
  async enhancePaymentRequirements(requirements, _supportedKind, _facilitatorExtensions) {
    return {
      ...requirements,
      extra: {
        ...requirements.extra,
        assetTransferMethod: ASSET_TRANSFER_METHOD,
        paymentFlow: PAYMENT_FLOW
      }
    };
  }
  /**
   * Binds the next unbound lnbtc requirement to the actual request.
   *
   * Core calls this hook once per accept, in order, and lets each call change
   * only the accept it is processing. Every earlier lnbtc accept is bound by
   * then, so the first unbound one (no `requestHash` yet) is the current accept.
   *
   * When a payment payload accompanies the request and no error is being
   * reported, the call only prepares matching: no invoice is issued, and the
   * accepted lnbtc invoice for this network fills the dynamic `invoice` field.
   * Otherwise the requirement gets a fresh request-bound invoice.
   *
   * @param ctx - Payment-required context with the transport context
   * @returns The enriched requirements
   */
  enrichPaymentRequiredResponse = async (ctx) => {
    const index = ctx.requirements.findIndex((r) => this.needsBinding(r));
    if (index < 0) return ctx.requirements;
    const binding = await this.bindingFor(ctx);
    const requirements = ctx.requirements[index];
    const bound = {
      ...requirements,
      extra: {
        ...requirements.extra,
        requestHash: binding.requestHash,
        requestBindingProfile: binding.requestBindingProfile,
        requestBindingParams: binding.requestBindingParams
      }
    };
    const accepted = ctx.error === void 0 ? paymentInContext(ctx) : void 0;
    if (accepted === void 0) {
      bound.extra.invoice = await this.issueInvoice(bound, ctx);
    } else {
      const invoice = acceptedInvoice(accepted, bound);
      if (invoice !== void 0) bound.extra.invoice = invoice;
    }
    return ctx.requirements.map((r, i) => i === index ? bound : r);
  };
  /**
   * Whether a requirement is an lnbtc requirement that has no binding yet.
   *
   * @param requirements - Candidate requirement
   * @returns Whether to bind it
   */
  needsBinding(requirements) {
    return requirements.scheme === SCHEME && isSupportedNetwork(requirements.network, this.networks) && requirements.extra?.requestHash === void 0;
  }
  /**
   * Computes the actual request's binding once per response and checks the
   * `http:1` resource URL.
   *
   * @param ctx - Payment-required context
   * @returns The binding
   */
  bindingFor(ctx) {
    const key = ctx.paymentRequiredResponse ?? ctx;
    let binding = this.bindings.get(key);
    if (binding === void 0) {
      binding = (async () => {
        const computed = await this.options.requestBinding(ctx.transportContext);
        if (computed.resourceUrl !== void 0 && ctx.resourceInfo?.url !== computed.resourceUrl) {
          throw new Error(
            `lnbtc http:1 requires PaymentRequired.resource.url (${ctx.resourceInfo?.url}) to equal the bound request URL (${computed.resourceUrl}): set the route's resource or publicOrigin`
          );
        }
        return computed;
      })();
      this.bindings.set(key, binding);
    }
    return binding;
  }
  /**
   * Issues and checks a fresh invoice for bound requirements.
   *
   * @param requirements - Requirements with the request binding set
   * @param ctx - Payment-required context
   * @returns The BOLT11 invoice
   */
  async issueInvoice(requirements, ctx) {
    const binding = validateRequirements(requirements, this.networks);
    if (this.options.allowInvoice && !await this.options.allowInvoice(ctx.transportContext)) {
      reject(Errors.issuanceDenied);
    }
    const invoice = await this.options.receiver.createInvoice({
      amountMsat: BigInt(requirements.amount),
      descriptionHash: binding.requestHash,
      expirySeconds: requirements.maxTimeoutSeconds,
      network: requirements.network
    });
    const options = { now: this.clock(), skew: this.skew };
    const decoded = validateInvoice(
      invoice,
      requirements,
      binding.requestHash,
      this.networks,
      options
    );
    checkExpiry(decoded, options, "unexpired");
    return invoice;
  }
};
function paymentInContext(ctx) {
  const transport = ctx.transportContext;
  const header = transport?.request?.adapter?.getHeader("payment-signature") ?? transport?.request?.paymentHeader;
  return ctx.paymentPayload ?? decodeHeader(header) ?? transport?.meta?.["x402/payment"];
}
function acceptedInvoice(payload, requirements) {
  const accepted = payload?.accepted;
  const invoice = accepted?.extra?.invoice;
  return accepted?.scheme === SCHEME && accepted.network === requirements.network && typeof invoice === "string" && invoice.length > 0 ? invoice : void 0;
}
function decodeHeader(header) {
  if (!header) return void 0;
  try {
    return decodePaymentSignatureHeader(header);
  } catch {
    return void 0;
  }
}
function satsToMsat(price) {
  const [, whole, fraction = ""] = SATS_PRICE.exec(price);
  if (fraction.length > 3 && /[1-9]/.test(fraction.slice(3))) reject(Errors.amount);
  return (BigInt(whole) * 1000n + BigInt(fraction.slice(0, 3).padEnd(3, "0"))).toString();
}

// lnbtc/src/exact/server/transport.ts
var AUTHORITY = /^(?:\[[0-9A-Fa-f:.]+\]|\[v[0-9A-Fa-f]+\.[A-Za-z0-9\-._~!$&'()*+,;=:]+\]|(?:[A-Za-z0-9\-._~!$&'()*+;=]|%[0-9A-Fa-f]{2})+)(?::[0-9]*)?$/;
var AUTHORITY_HEADERS = ["host", ":authority", "x-forwarded-host"];
var SCHEME_TOKEN = /^[A-Za-z][A-Za-z0-9+.-]*$/;
async function adapterRawBody(context) {
  const adapter = context.request.adapter;
  const body = await adapter.getBody?.();
  if (body instanceof Uint8Array) return body;
  const length = adapter.getHeader("content-length");
  const hasContent = adapter.getHeader("transfer-encoding") !== void 0 || length !== void 0 && !/^\s*0+\s*$/.test(length) || !isEmptyParsedBody(body);
  if (!hasContent) return new Uint8Array();
  throw new TypeError(
    "lnbtc http:1 binding needs the raw request body bytes: mount a raw body parser (e.g. express.raw()) for this route or pass rawBody"
  );
}
function isEmptyParsedBody(body) {
  if (body === void 0 || body === null || body === "") return true;
  return typeof body === "object" && Object.getPrototypeOf(body) === Object.prototype && Object.keys(body).length === 0;
}
function httpTransportBinding(config) {
  const origin = config.publicOrigin.replace(/\/+$/, "");
  const boundHeaders = [...config.boundHeaders ?? []];
  if (/[?#]/.test(origin)) throw new LnbtcError(Errors.requestBinding);
  httpRequestBinding({
    method: "GET",
    url: `${origin}/`,
    boundHeaders,
    getHeader: () => void 0
  });
  return async (transportContext) => {
    const context = transportContext;
    const adapter = context?.request?.adapter;
    if (!context || !adapter) throw new LnbtcError(Errors.requestBinding);
    const target = requestTarget(adapter.getUrl(), (name) => authorityHeader(adapter, name));
    const body = config.rawBody ? await config.rawBody(context) : await adapterRawBody(context);
    return httpRequestBinding({
      method: adapter.getMethod(),
      url: origin + target,
      body,
      boundHeaders,
      getHeader: (name) => adapter.getHeader(name)
    });
  };
}
function authorityHeader(adapter, name) {
  if (!name.startsWith(":")) return adapter.getHeader(name);
  try {
    return adapter.getHeader(name);
  } catch {
    return void 0;
  }
}
function requestTarget(url, getHeader) {
  const match = /^(https?):\/\/([^/?#]*)(.*)$/i.exec(url);
  if (!match) throw new LnbtcError(Errors.requestBinding);
  const [, scheme, authority, rest] = match;
  const forwardedProto = getHeader("x-forwarded-proto");
  if (forwardedProto !== void 0 && !hops(forwardedProto).every((p) => SCHEME_TOKEN.test(p))) {
    throw new LnbtcError(Errors.requestBinding);
  }
  const sources = AUTHORITY_HEADERS.flatMap((name) => {
    const value = getHeader(name);
    return value === void 0 ? [] : hops(value);
  });
  if (!sources.every((source) => AUTHORITY.test(source))) {
    throw new LnbtcError(Errors.requestBinding);
  }
  const actual = normalizeAuthority(authority, scheme);
  if (!sources.some((source) => normalizeAuthority(source, scheme) === actual)) {
    throw new LnbtcError(Errors.requestBinding);
  }
  if (rest === "") return "/";
  if (!rest.startsWith("/") || rest.startsWith("//")) throw new LnbtcError(Errors.requestBinding);
  return rest;
}
function hops(value) {
  return value.split(",").map((part) => part.replace(/^[\t ]+|[\t ]+$/g, ""));
}
function normalizeAuthority(authority, scheme) {
  const lower = authority.toLowerCase();
  const defaultPort = scheme.toLowerCase() === "https" ? ":443" : ":80";
  return lower.endsWith(defaultPort) ? lower.slice(0, -defaultPort.length) : lower;
}

// lnbtc/src/exact/facilitator/scheme.ts
import { sha256 as sha2563 } from "@noble/hashes/sha2";
import { bytesToHex as bytesToHex3, hexToBytes as hexToBytes2 } from "@noble/hashes/utils";
var SCHEME_EXTRA_FIELDS = /* @__PURE__ */ new Set([
  "assetTransferMethod",
  "paymentFlow",
  "invoice",
  "requestHash",
  "requestBindingProfile",
  "requestBindingParams"
]);
var ExactLnbtcScheme2 = class {
  scheme = SCHEME;
  caipFamily = CAIP_FAMILY;
  replayStore;
  skew;
  clock;
  networks;
  /**
   * Creates the facilitator scheme.
   *
   * @param options - Replay store, clock, skew, and networks
   */
  constructor(options) {
    const skew = options.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS;
    validateSkew(skew);
    this.replayStore = options.replayStore;
    this.skew = skew;
    this.clock = options.clock ?? unixNow;
    this.networks = options.networks ?? LNBTC_NETWORKS;
  }
  /**
   * Advertises the only supported transfer method and flow.
   *
   * @param network - Network identifier
   * @returns Supported-kind extra
   */
  getExtra(network) {
    if (!isSupportedNetwork(network, this.networks)) return void 0;
    return { assetTransferMethod: ASSET_TRANSFER_METHOD, paymentFlow: PAYMENT_FLOW };
  }
  /**
   * Lightning settlement uses no facilitator signers.
   *
   * @param _network - Network identifier
   * @returns An empty list
   */
  getSigners(_network) {
    return [];
  }
  /**
   * The `upfront` flow does not use `/verify`, so it always fails without
   * reading or consuming the proof: a positive result could let a server run
   * the request before the replay insert in `/settle`.
   *
   * @param _payload - Payment payload
   * @param _requirements - Payment requirements
   * @returns An invalid result with the payment-flow reason
   */
  async verify(_payload, _requirements) {
    return { isValid: false, invalidReason: Errors.paymentFlow };
  }
  /**
   * Validates the proof in specification order, then atomically consumes
   * `network:payment_hash`. A replay store error propagates: nothing settles.
   *
   * @param payload - Payment payload carrying `accepted` and the preimage
   * @param requirements - Server-computed requirements, including the expected request hash
   * @returns The settlement result; `transaction` is the payment hash
   */
  async settle(payload, requirements) {
    const network = requirements.network;
    const options = { now: this.clock(), skew: this.skew };
    let key;
    let paymentHash;
    let retainUntil;
    try {
      const accepted = matchCoreFields(payload?.accepted, requirements);
      validateCoreTerms(requirements, this.networks);
      const expected = this.matchExtra(accepted, requirements);
      requireInvoice(requirements.extra?.invoice);
      requireInvoice(accepted.extra?.invoice);
      const invoice = validateInvoice(
        accepted.extra.invoice,
        requirements,
        expected,
        this.networks,
        options
      );
      validatePreimage(payload.payload?.preimage, invoice.paymentHash);
      checkExpiry(invoice, options, "settlement");
      paymentHash = invoice.paymentHash;
      key = `${network}:${paymentHash}`;
      retainUntil = invoice.timestamp + invoice.expirySeconds + this.skew + REPLAY_RETENTION_SECONDS;
    } catch (error) {
      if (error instanceof LnbtcError) return failure(error.reason, network);
      throw error;
    }
    if (await this.replayStore.consume(key, retainUntil) !== true) {
      return failure(Errors.duplicateSettlement, network);
    }
    return { success: true, transaction: paymentHash, network };
  }
  /**
   * Step 3: transfer method, flow, request binding, and other declared extras.
   *
   * @param accepted - Client-echoed requirements
   * @param requirements - Server-computed requirements
   * @returns The expected request hash
   */
  matchExtra(accepted, requirements) {
    validateMethodAndFlow(requirements.extra);
    validateMethodAndFlow(accepted.extra);
    const expected = parseBindingExtra(requirements.extra);
    const echoed = parseBindingExtra(accepted.extra);
    if (!bindingsEqual(expected, echoed)) reject(Errors.requestMismatch);
    const echoedExtra = accepted.extra;
    for (const [field, value] of Object.entries(requirements.extra)) {
      if (SCHEME_EXTRA_FIELDS.has(field)) continue;
      if (!Object.prototype.hasOwnProperty.call(echoedExtra, field)) reject(Errors.extraMismatch);
      if (!jcsEqual(value, echoedExtra[field])) reject(Errors.extraMismatch);
    }
    return expected.requestHash;
  }
};
function matchCoreFields(accepted, requirements) {
  if (typeof accepted !== "object" || accepted === null) reject(Errors.unsupportedScheme);
  if (accepted.scheme !== requirements.scheme) reject(Errors.unsupportedScheme);
  if (accepted.network !== requirements.network) reject(Errors.networkMismatch);
  if (accepted.amount !== requirements.amount) reject(Errors.amountMismatch);
  if (accepted.asset !== requirements.asset) reject(Errors.asset);
  if (accepted.payTo !== requirements.payTo) reject(Errors.payToMismatch);
  if (accepted.maxTimeoutSeconds !== requirements.maxTimeoutSeconds) {
    reject(Errors.maxTimeoutMismatch);
  }
  return accepted;
}
function requireInvoice(invoice) {
  if (invoice === void 0 || invoice === null || invoice === "") reject(Errors.invoiceMissing);
}
function validatePreimage(preimage, paymentHash) {
  if (preimage === void 0 || preimage === null) reject(Errors.preimageMissing);
  if (typeof preimage !== "string" || !/^[0-9a-f]*$/.test(preimage)) {
    reject(Errors.preimageMalformed);
  }
  if (preimage.length !== 64) reject(Errors.preimageLength);
  if (bytesToHex3(sha2563(hexToBytes2(preimage))) !== paymentHash) {
    reject(Errors.preimageHashMismatch);
  }
}
function jcsEqual(a, b) {
  try {
    return canonicalize(a) === canonicalize(b);
  } catch {
    return false;
  }
}
function failure(reason, network) {
  return { success: false, errorReason: reason, transaction: "", network };
}

// lnbtc/src/exact/client/scheme.ts
import { sha256 as sha2564 } from "@noble/hashes/sha2";
import { bytesToHex as bytesToHex4, hexToBytes as hexToBytes3 } from "@noble/hashes/utils";
var ExactLnbtcScheme3 = class {
  scheme = SCHEME;
  schemeHooks;
  options;
  skew;
  clock;
  networks;
  /**
   * Creates the client scheme.
   *
   * @param options - Payer adapter, request binding provider, clock, and skew
   */
  constructor(options) {
    const skew = options.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS;
    validateSkew(skew);
    this.options = options;
    this.skew = skew;
    this.clock = options.clock ?? unixNow;
    this.networks = options.networks ?? LNBTC_NETWORKS;
    this.schemeHooks = { onBeforePaymentCreation: (ctx) => this.checkResource(ctx) };
  }
  /**
   * Validates the challenge against the intended request, pays the invoice,
   * and verifies the returned preimage.
   *
   * @param x402Version - Protocol version
   * @param requirements - Selected payment requirements
   * @param context - Spend cap from the client's spend controls, if any
   * @returns The payload carrying the preimage
   */
  async createPaymentPayload(x402Version, requirements, context) {
    const advertised = validateRequirements(requirements, this.networks);
    assertWithinCap(requirements.amount, context?.maxAmountPerPayment);
    const intended = await this.options.requestBinding();
    if (!bindingsEqual(intended, advertised)) reject(Errors.requestMismatch);
    const invoiceText = requirements.extra.invoice;
    const options = { now: this.clock(), skew: this.skew };
    const invoice = validateInvoice(
      invoiceText,
      requirements,
      intended.requestHash,
      this.networks,
      options
    );
    checkExpiry(invoice, options, "unexpired");
    const payment = await this.options.payer.payInvoice(invoiceText, requirements.network);
    if (payment.invoice !== invoiceText) reject(Errors.payerInvoiceMismatch);
    if (payment.paymentHash !== invoice.paymentHash) reject(Errors.payerPaymentHashMismatch);
    if (payment.amountMsat !== invoice.amountMsat) reject(Errors.payerAmountMismatch);
    if (payment.status === "in_flight") reject(Errors.paymentInFlight);
    if (payment.status !== "paid") reject(Errors.paymentNotPaid);
    const preimage = payment.preimage;
    if (preimage === void 0 || preimage === null) reject(Errors.payerPreimageRequired);
    if (typeof preimage !== "string" || !/^[0-9a-f]{64}$/.test(preimage)) {
      reject(Errors.payerPreimageMalformed);
    }
    if (bytesToHex4(sha2564(hexToBytes3(preimage))) !== invoice.paymentHash) {
      reject(Errors.payerPreimageHashMismatch);
    }
    return { x402Version, payload: { preimage } };
  }
  /**
   * For `http:1`, requires `PaymentRequired.resource.url` to equal the
   * intended request URL before any payment.
   *
   * @param ctx - Payment creation context
   * @returns An abort result on mismatch
   */
  async checkResource(ctx) {
    try {
      const intended = await this.options.requestBinding();
      if (intended.requestBindingProfile === HTTP_PROFILE && ctx.paymentRequired.resource?.url !== intended.resourceUrl) {
        return { abort: true, reason: Errors.requestMismatch };
      }
    } catch (error) {
      if (error instanceof LnbtcError) return { abort: true, reason: error.reason };
      throw error;
    }
  }
};
function assertWithinCap(amount, cap) {
  if (cap === void 0) return;
  if (!/^[0-9]+$/.test(cap) || BigInt(amount) > BigInt(cap)) {
    throw new Error(`lnbtc amount ${amount} msat exceeds maxAmountPerPayment ${cap}`);
  }
}
export {
  ExactLnbtcScheme3 as ExactLnbtcClient,
  ExactLnbtcScheme2 as ExactLnbtcFacilitator,
  ExactLnbtcScheme as ExactLnbtcServer,
  httpRequestBinding,
  httpTransportBinding
};
