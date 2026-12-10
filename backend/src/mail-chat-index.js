import { cosine, normalize } from "./core.js";
import { env, Mail } from "./store.js";
import { mailBodyVersion } from "./mail-body.js";

export const embeddingModel = () => env.MAIL_CHAT_EMBED_MODEL || "all-minilm";
export function indexBody(body = "") {
  const passages = [];
  let from = 0;
  while (from < body.length) {
    const end = Math.min(body.length, from + 900);
    const boundary = body.lastIndexOf("\n", end);
    const to = end < body.length && boundary > from + 450 ? boundary + 1 : end;
    if (body.slice(from, to).trim()) passages.push({ from, to });
    if (to === body.length) break;
    from = to - 100;
  }
  return passages;
}

export function isVerificationMail(mail) {
  return /\b(?:verification code|one[ -]time (?:password|code|passcode)|security code|sign[ -]in code|login code|2fa code|otp)\b/i
    .test((mail.subject || "") + "\n" + (mail.body || ""));
}

const actionWords = /\b(deadline|due|submit|register|expires?|payment|required|confirm(?:ed)?|scheduled|rescheduled|cancelled|interview|assessment|approved|rejected|payment|starting|starts|arriv(?:es|ed)|deliver(?:y|ed)|\d{1,2}:\d{2}|\d{1,2}\s*(?:am|pm))\b/gi;
export function readableSpans(text) {
  return text.split(/https?:\/\/[^\s<>\]]+|[a-z0-9_+=/-]{38,}/gi)
    .map(span => span.replace(/^[\s<>()[\]]+|[\s<>()[\]]+$/g, "").trim())
    .filter(span => (span.match(/\p{L}{2,}/gu) || []).length >= 3);
}

export function takeaway(text) {
  const lines = (text.match(/[^\r\n]+/g) || []).flatMap(readableSpans);
  let best = null;
  for (const line of lines) {
    const sentences = line.match(/[^.!?]+(?:[.!?](?=\s|$)|$)/g) || [line];
    for (let sentence of sentences) {
      sentence = sentence.replace(/\s*(?:<|\[)?https?:\/\/[^\s<>\]]+(?:>|\])?/gi, "").trim();
      if (sentence.length < 16 || /^(?:https?:|view in browser|unsubscribe|copyright|privacy policy|all rights reserved|\[image)/i.test(sentence)) continue;
      const score = (sentence.match(actionWords) || []).length * 30 + Math.min(sentence.length, 150) / 10;
      if (!best || score > best.score) {
        const quote = sentence.length > 230 ? sentence.slice(0, 230).replace(/\s+\S*$/, "") : sentence;
        // Keep quotes verifiable even when removing a URL would join two separate spans.
        if (normalize(text).includes(normalize(quote))) best = { quote, score };
      }
    }
  }
  return best;
}

export async function embedLocally(input) {
  const base = new URL(env.MAIL_CHAT_OLLAMA_URL || "http://127.0.0.1:11434");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) throw Error("Embedding endpoint must be local.");
  const result = await fetch(new URL("/api/embed", base), {
    method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error",
    body: JSON.stringify({ model: embeddingModel(), input, truncate: true, keep_alive: "2m" }),
    signal: AbortSignal.timeout(20000),
  });
  if (!result.ok) throw Error("Local embedding model unavailable.");
  const { embeddings } = await result.json();
  if (!Array.isArray(embeddings) || embeddings.length !== input.length || !embeddings.every(vector =>
    Array.isArray(vector) && vector.length && vector.every(Number.isFinite))) throw Error("Invalid local embedding.");
  return embeddings;
}

export function quantize(vector) {
  return Buffer.from(Int8Array.from(vector, value => Math.round(Math.max(-1, Math.min(1, value)) * 127)).buffer).toString("base64");
}

export function similarity(vector, encoded) {
  if (!encoded || !vector) return 0;
  const bytes = Buffer.from(encoded, "base64");
  return cosine(vector, new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length));
}

export async function indexPendingMail(owner) {
  const model = embeddingModel();
  const rows = await Mail.find({ owner, bodyVersion: mailBodyVersion, chatEmbeddingModel: { $ne: model }, "chatPassages.0": { $exists: true } })
    .sort({ received: -1 }).limit(10).select("id hash subject body +chatPassages").lean();
  const pending = [];
  for (const mail of rows) {
    const batch = mail.chatPassages.map(({ from, to }) => (mail.subject || "").slice(0, 100) + "\n" + mail.body.slice(from, to));
    try {
      const vectors = [];
      for (let i = 0; i < batch.length; i += 12) vectors.push(...await embedLocally(batch.slice(i, i + 12)));
      pending.push({ updateOne: {
        filter: { owner, id: mail.id, hash: mail.hash },
        update: { $set: { chatEmbeddingModel: model, chatPassages: mail.chatPassages.map((passage, index) => ({ ...passage, vector: quantize(vectors[index]) })) } },
      } });
    } catch {
      break;
    }
  }
  if (pending.length) await Mail.bulkWrite(pending, { ordered: false });
}
