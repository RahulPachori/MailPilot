import { cosine } from "./core.js";
import { embedLocally, embeddingModel, indexBody, isVerificationMail, readableSpans, similarity, takeaway } from "./mail-chat-index.js";
import { matchesMetadata, wordList } from "./mail-chat-question.js";
import { Mail } from "./store.js";
import { mailBodyVersion } from "./mail-body.js";

const intentExamples = [
  "Bring me up to speed on my inbox and give me a digest of the main updates.",
  "What have I missed in my email? What should I know about my mail?",
  "Find the details and answer one specific question about an email.",
  "Which email mentioned this subject and what did it say?",
];
let intentVectors;
let intentModel;

export async function inferIntent(plan, mails, question, earlierQuestions) {
  if (!plan.ambiguous || !mails.some(mail => mail.chatEmbeddingModel === embeddingModel())) return {};
  try {
    const model = embeddingModel();
    if (!intentVectors || model !== intentModel) {
      intentModel = model;
      intentVectors = embedLocally(intentExamples).catch(() => null);
    }
    const [vectors, [query]] = await Promise.all([
      intentVectors, embedLocally([plan.earlier.length ? [...earlierQuestions, question].join("\n") : question]),
    ]);
    if (!vectors) {
      intentVectors = undefined;
      return { vector: query };
    }
    const scores = vectors.map(vector => cosine(query, vector));
    const summary = Math.max(scores[0], scores[1]);
    return { overview: summary >= 0.46 && summary - Math.max(scores[2], scores[3]) >= 0.09, vector: query };
  } catch {
    return {};
  }
}

function inScope(mail, plan) {
  const time = new Date(mail.received ?? NaN).getTime();
  return time >= +plan.start && time < +plan.end
    && !plan.excluded.some(label => mail.labels?.includes(label))
    && plan.required.every(label => mail.labels?.includes(label))
    && matchesMetadata(mail, plan);
}

export async function loadScopedMail(owner, user, plan) {
  const rows = [];
  let refreshing = 0;
  const bounds = { received: { $gte: plan.start.toJSDate(), $lt: plan.end.toJSDate() } };
  const labels = { $nin: plan.excluded, ...(plan.required.length && { $all: plan.required }) };
  const direct = ["count", "existence", "list"].includes(plan.mode);
  const fields = "id subject from received labels bodyVersion" + (plan.fullContext ? " to cc thread body"
    : direct ? (plan.current.length ? " body" : "") : " to cc body +chatPassages +chatEmbeddingModel");
  for await (const mail of Mail.find({ owner, ...bounds, labels }).select(fields).lean().cursor()) {
    if (inScope(mail, plan)) {
      if (!user.demo && mail.bodyVersion !== mailBodyVersion) {
        refreshing++;
        delete mail.body;
        delete mail.chatPassages;
        delete mail.chatEmbeddingModel;
      }
      rows.push(mail);
    }
  }
  const fresh = user.lastSync && Date.now() - new Date(user.lastSync).getTime() < 3 * 60000;
  const ready = user.mailWindowZone === plan.now.zoneName && user.mailBodyVersion === mailBodyVersion && user.backfilled && !user.syncError && fresh;
  return { mails: rows, refreshing, coverage: !user.connected ? "cache" : ready && !refreshing ? "index" : "partial" };
}

function passages(mail) {
  return (mail.chatPassages || indexBody(mail.body)).map(chunk => ({
    mail, text: mail.body.slice(chunk.from, chunk.to).trim(), vector: chunk.vector,
  }));
}

export function digestSources(mails) {
  return mails.flatMap(mail => {
    if (isVerificationMail(mail)) return [{ mail, private: true, score: 0 }];
    let best;
    for (const passage of passages(mail)) {
      const point = takeaway(passage.text);
      if (point && (!best || point.score > best.score)) best = { mail, text: point.quote, score: point.score };
    }
    return [best || { mail, text: "", score: 0 }];
  }).sort((a, b) => b.score - a.score || Date.parse(b.mail.received) - Date.parse(a.mail.received));
}

export async function relevantPassages(mails, plan, question, earlierQuestions, plannedVector) {
  const candidates = [];
  const usable = mails.filter(mail => !isVerificationMail(mail));
  let vector = plannedVector;
  if (!vector && usable.some(mail => mail.chatEmbeddingModel === embeddingModel())) {
    try {
      [vector] = await embedLocally([plan.earlier.length ? [...earlierQuestions, question].join("\n") : question]);
    } catch {
      // The local keyword ranking remains usable while the embedding model loads.
    }
  }
  for (const mail of usable) {
    const header = new Set(wordList((mail.subject || "") + " " + (mail.from || "")));
    for (const passage of passages(mail)) {
      const body = new Set(wordList(passage.text));
      const lexical = plan.current.reduce((sum, word) => sum + (header.has(word) ? 5 : 0) + (body.has(word) ? 3 : 0), 0)
        + plan.earlier.reduce((sum, word) => sum + (header.has(word) ? 2 : 0) + (body.has(word) ? 2 : 0), 0)
        + [...plan.related].filter(word => header.has(word) || body.has(word)).length;
      const semantic = mail.chatEmbeddingModel === embeddingModel() ? similarity(vector, passage.vector) : 0;
      if (lexical || semantic >= 0.36) candidates.push({ ...passage, score: Math.log1p(lexical) + Math.max(0, semantic) * 4 });
    }
  }
  candidates.sort((a, b) => b.score - a.score || Date.parse(b.mail.received) - Date.parse(a.mail.received));
  return { candidates, method: vector ? "hybrid" : "keyword" };
}

export function cloudSources(candidates) {
  const selected = [];
  const counts = new Map();
  let bytes = 0;
  for (const candidate of candidates) {
    if (candidate.private || !candidate.text?.trim()) continue;
    const key = candidate.mail.id;
    const used = counts.get(key) || 0;
    if (used >= 2) continue;
    const text = readableSpans(candidate.text).join("\n");
    if (!text) continue;
    const size = Buffer.byteLength(text, "utf8");
    if (size > 3600 - bytes) continue;
    bytes += size;
    counts.set(key, used + 1);
    selected.push({ ...candidate, text, original: candidate.text });
    if (selected.length === 10) break;
  }
  return selected;
}
