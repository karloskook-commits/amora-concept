import { createHmac, timingSafeEqual } from "node:crypto";

type SignatureInput = {
  dataId: string;
  requestId: string | null;
  signature: string | null;
  secret: string;
  now?: number;
};

// Orders uses alphanumeric IDs. Normalize the ID in the signature manifest,
// not in the provider API request (which uses the original canonical ID).
export function webhookSignature(secret: string, id: string, requestId: string, ts: string) {
  const manifest = `id:${id.toLowerCase()};request-id:${requestId};ts:${ts};`;
  return createHmac("sha256", secret).update(manifest).digest("hex");
}

export function verifyWebhookSignature(input: SignatureInput) {
  const { dataId, requestId, signature, secret, now = Date.now() } = input;
  if (!/^[A-Za-z0-9]{1,110}$/.test(dataId) || !requestId ||
      !/^[A-Za-z0-9_-]{1,200}$/.test(requestId) ||
      !signature || signature.length > 512 || secret.trim().length < 32) return false;
  const entries = signature.split(",").map(part => part.trim());
  if (entries.length !== 2) return false;
  const tsFields = entries.filter(part => /^ts=\d{10}(?:\d{3})?$/.test(part));
  const v1Fields = entries.filter(part => /^v1=[0-9a-fA-F]{64}$/.test(part));
  if (tsFields.length !== 1 || v1Fields.length !== 1) return false;
  const ts = tsFields[0].slice(3);
  const tsMs = Number(ts) * (ts.length === 10 ? 1000 : 1);
  if (Math.abs(now - tsMs) > 5 * 60 * 1000) return false;
  const expected = Buffer.from(webhookSignature(secret, dataId, requestId, ts), "hex");
  const supplied = Buffer.from(v1Fields[0].slice(3), "hex");
  return timingSafeEqual(expected, supplied);
}
