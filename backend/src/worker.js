import { Worker } from "bullmq";
import cron from "node-cron";
import {
  redis,
  localMode,
  connect,
  ai,
  sync,
  User,
  Mail,
  Item,
  Notice,
  queueSync,
  emit,
  log,
} from "./store.js";
import { analyze, interactive } from "./analysis.js";
import { chatProgressKey, chatWithMailbox } from "./mail-chat.js";
import { chatWithWeeklyMailbox } from "./weekly-chat.js";
import { indexPendingMail } from "./mail-chat-index.js";
import { ensureEmbeddingService } from "./mail-chat-setup.js";
import { synchronize } from "./gmail.js";
import { fail } from "./core.js";
if (localMode && process.argv[1]?.endsWith("worker.js"))
  throw Error("Local mode starts the worker automatically. Run npm start.");
await connect();
void ensureEmbeddingService().catch(() => log.warn("Local embedding model setup incomplete"));
await ai.setGlobalConcurrency(1);
await sync.setGlobalConcurrency(1);
const connection = redis;
const startWorker = (queue, fn) =>
  localMode ? queue.start(fn) : new Worker(queue.name, fn, { connection });
const workers = [
  startWorker(sync, async (j) => {
    try {
      await synchronize(j.data.owner);
      await indexPendingMail(j.data.owner).catch(() => log.warn("Mailbox embeddings could not be saved"));
    } catch (e) {
      await User.updateOne(
        { _id: j.data.owner },
        {
          syncError:
            "Sync failed. Check Google consent and service availability.",
        },
      );
      throw Error("Synchronization failed");
    }
  }),
  startWorker(ai, async (j) => {
    const { owner, id } = j.data;
    try {
      if (j.name === "analyze")
        return (await analyze(owner, id, j.data.manual,j.data.cloudConsent)) ?? null;
      if (j.name === "chat" || j.name === "weekly-chat") {
        const answer = j.name === "weekly-chat" ? chatWithWeeklyMailbox : chatWithMailbox;
        return await answer(owner, j.data, async progress => {
          try { await redis.set(chatProgressKey(j.id), JSON.stringify(progress), "EX", 3600); }
          catch { /* Job results remain available even if progress storage fails. */ }
        });
      }
      return await interactive(owner, j.name, j.data);
    } catch (e) {
      const reason = e.public ? e.message : "AI job failed";
      if (j.name === "analyze")
        await Mail.updateOne(
          { owner, id },
          {
            stage: "failed",
            reason,
          },
        );
      throw fail(422, reason);
    }
  }),
];
for (const w of workers)
  w.on("error", (e) => log.error({ code: e.code }, "Worker connection error"));
async function tick() {
  for await (const u of User.find({ connected: true }).select("_id").cursor())
    await queueSync(String(u._id));
  for await (const i of Item.find({
    kind: "reminder",
    status: { $in: ["PENDING", "SNOOZED"] },
    needsReview: { $ne: true },
    notifyAt: { $lte: new Date() },
  }).limit(100)) {
    const key = i.id + "-" + i.notifyAt.toISOString();
    await Notice.updateOne(
      { owner: i.owner, key },
      { $setOnInsert: { title: i.title, source: i.source, read: false } },
      { upsert: true },
    );
    await Item.updateOne(
      { _id: i.id, notifyAt: i.notifyAt },
      { $unset: { notifyAt: 1 } },
    );
    await emit(i.owner, "notification", { key });
  }
  const day = new Date().toISOString().slice(0, 10);
  for await (const u of User.find({}).select("_id").cursor()) {
    const count = await Item.countDocuments({
      owner: u.id,
      status: "PENDING",
      kind: "reminder",
    });
    await Notice.updateOne(
      { owner: u.id, key: "brief-" + day },
      {
        $setOnInsert: {
          title: day + " daily briefing: " + count + " pending reminders",
          read: false,
        },
      },
      { upsert: true },
    );
  }
}
cron.schedule(
  "* * * * *",
  () => tick().catch(() => log.warn("Scheduler retry next minute")),
  { noOverlap: true },
);
log.info("Workers ready");
