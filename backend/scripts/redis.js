import Redis from "ioredis";
import { Queue, Worker, QueueEvents } from "bullmq";
import { randomUUID } from "node:crypto";
process.loadEnvFile();
const connection = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
  connectTimeout: 5000,
  retryStrategy: () => null,
});
const name = "mailpilot-check-" + randomUUID(),
  queue = new Queue(name, { connection }),
  events = new QueueEvents(name, { connection });
let worker;
try {
  const info = await connection.info("server");
  console.log(info.split("\n").find((l) => l.startsWith("redis_version")));
  try {
    const [, policy] = await connection.config("GET", "maxmemory-policy");
    if (policy !== "noeviction")
      throw Error("Expected noeviction, got " + policy);
    console.log("Eviction policy verified.");
  } catch (e) {
    if (!/unknown command|NOPERM|not allowed/i.test(e.message)) throw e;
    console.log("Inspect the eviction policy in the Redis provider console.");
  }
  worker = new Worker(name, async (j) => j.data.n + 1, { connection });
  await events.waitUntilReady();
  await queue.setGlobalConcurrency(1);
  const job = await queue.add("probe", { n: 2 });
  if ((await job.waitUntilFinished(events, 12000)) !== 3)
    throw Error("Unexpected worker response");
  console.log("Queue scripts, coordination and events passed.");
} finally {
  await worker?.close();
  await events.close();
  await queue.obliterate({ force: true });
  await queue.close();
  await connection.quit();
}
