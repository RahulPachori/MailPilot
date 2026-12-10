import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
export const hash = (text) => createHash("sha256").update(text).digest("hex");
export const nonce = () => randomBytes(32).toString("base64url");
export function seal(value, key) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), data]
    .map((x) => x.toString("base64url"))
    .join(".");
}
export function unseal(value, key) {
  const [iv, tag, data] = value
    .split(".")
    .map((x) => Buffer.from(x, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  cipher.setAuthTag(tag);
  return JSON.parse(
    Buffer.concat([cipher.update(data), cipher.final()]).toString(),
  );
}
export const normalize = (s) =>
  s.normalize("NFKC").replace(/\s+/gu, " ").trim();
export function hasEvidence(body, quote) {
  return (
    Boolean(normalize(quote)) && normalize(body).includes(normalize(quote))
  );
}
export function chunks(text, size = 1600) {
  const out = [];
  for (let offset = 0; offset < text.length; offset += size - 120)
    out.push({ offset, text: text.slice(offset, offset + size) });
  return out;
}
export function cosine(a, b) {
  if (!a?.length || a.length !== b?.length) return 0;
  let dot = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] ** 2;
    y += b[i] ** 2;
  }
  return x * y ? dot / Math.sqrt(x * y) : 0;
}
export function fail(status, message) {
  return Object.assign(new Error(message), { status, public: true });
}
