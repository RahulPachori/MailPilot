import mongoose from "mongoose";
import Redis from "ioredis";
import { Queue } from "bullmq";
import pino from "pino";
try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
export const env = process.env,
  log = pino();
if (
  !/^[0-9a-f]{64}$/i.test(env.ENCRYPTION_KEY) ||
  env.JWT_SECRET?.length < 32 ||
  !env.JWT_SECRET
)
  throw Error("Run npm run setup first");
export const localMode = env.QUEUE_MODE === "local";
const runtime = localMode
  ? (await import("./local-runtime.js")).createLocalRuntime(
      "mailpilot-jobs.sqlite",
    )
  : null;
export const redis = localMode
  ? runtime.coordination
  : new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const makeQueue = (name) =>
  localMode ? runtime.queue(name) : new Queue(name, { connection: redis });
export const ai = makeQueue("mailpilot-ai"),
  sync = makeQueue("mailpilot-sync");
const { Schema } = mongoose;
function model(name, fields, indexes = []) {
  const schema = new Schema(fields, { timestamps: true, versionKey: false });
  for (const [keys, opts] of indexes) schema.index(keys, opts);
  return mongoose.model(name, schema);
}
const owner = { type: String, required: true, index: true };
export const User = model("User", {
  sub: { type: String, unique: true },
  email: String,
  credentials: { type: String, select: false },
  connected: Boolean,
  calendar: Boolean,
  demo: Boolean,
  paused: Boolean,
  timezone: String,
  history: String,
  page: String,
  backfilled: Boolean,
  generation: String,
  mailWindowZone: String,
  mailWindowStart: Date,
  mailBodyVersion: Number,
  lastSync: Date,
  syncError: String,
});
export const Session = model("Session", {
  owner,
  token: { type: String, unique: true },
  expires: { type: Date, expires: 0 },
});
export const Mail = model(
  "Mail",
  {
    owner,
    id: String,
    thread: String,
    subject: String,
    from: String,
    to: String,
    cc: String,
    received: Date,
    expiresAt: { type: Date, expires: 0 },
    labels: [String],
    snippet: String,
    body: String,
    bodyVersion: Number,
    hasHtml: Boolean,
    headers: Object,
    attachments: [Object],
    hash: String,
    generation: String,
    stage: String,
    reason: String,
    analysis: Object,
    vector: { type: [Number], select: false },
    chatPassages: { type: [Object], select: false, default: undefined },
    chatEmbeddingModel: { type: String, select: false },
  },
  [
    [{ owner: 1, id: 1 }, { unique: true }],
    [{ owner: 1, received: -1, id: -1 }, {}],
    [{ owner: 1, thread: 1 }, {}],
  ],
);
export const Item = model(
  "Item",
  {
    owner,
    key: String,
    kind: String,
    title: String,
    description: String,
    type: String,
    priority: String,
    status: String,
    dueAt: Date,
    dateOnly: String,
    endDateOnly: String,
    sourceReceived: Date,
    sourceSubject: String,
    endAt: Date,
    dateText: String,
    datePrecision: String,
    timezone: String,
    source: String,
    thread: String,
    sender: String,
    sourceQuote: String,
    confidence: Number,
    needsReview: Boolean,
    notifyAt: Date,
    calendarId: String,
  },
  [
    [{ owner: 1, key: 1 }, { unique: true }],
    [{ owner: 1, dueAt: -1 }, {}],
  ],
);
export const Notice = model(
  "Notice",
  { owner, key: String, title: String, source: String, read: Boolean },
  [[{ owner: 1, key: 1 }, { unique: true }]],
);
export const Send = model(
  "Send",
  { owner, key: String, state: String, result: Object },
  [[{ owner: 1, key: 1 }, { unique: true }]],
);
export async function connect() {
  if (mongoose.connection.readyState !== 1)
    await mongoose.connect(env.MONGO_URI);
  await Promise.all(
    [User, Session, Mail, Item, Notice, Send].map((m) => m.init()),
  );
}
export const emit = (owner, event, data) =>
  redis.publish("mailpilot-events", JSON.stringify({ owner, event, data }));
export const opts = {
  attempts: 4,
  backoff: { type: "exponential", delay: 3000, jitter: 0.3 },
  removeOnComplete: { age: 3600, count: 200 },
  removeOnFail: { age: 86400, count: 100 },
};
export const queueSync = (owner) =>
  sync.add(
    "sync",
    { owner },
    {
      ...opts,
      jobId: "sync-" + owner,
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
