import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalRuntime } from "../src/local-runtime.js";
it("restores pending jobs, prioritizes interactive work and retains the result", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mailpilot-")),
    path = join(dir, "jobs.db");
  let runtime = createLocalRuntime(path);
  try {
    runtime.queue("ai").add("background", {}, { priority: 10 });
    const job = runtime
      .queue("ai")
      .add("interactive", { owner: "user" }, { priority: 1 });
    runtime.close();
    runtime = createLocalRuntime(path);
    const q = runtime.queue("ai"),
      order = [];
    q.start(async (j) => {
      order.push(j.name);
      return j.data.owner || null;
    });
    await new Promise((resolve, reject) => {
      const until = Date.now() + 4000;
      const timer = setInterval(() => {
        if (order.length === 2) {
          clearInterval(timer);
          resolve();
        } else if (Date.now() > until) {
          clearInterval(timer);
          reject(Error("timeout"));
        }
      }, 30);
    });
    expect(order).toEqual(["interactive", "background"]);
    expect(q.getJob(job.id).returnvalue).toBe("user");
    const c = runtime.coordination;
    expect(c.set("state", "one", "EX", 10, "NX")).toBe("OK");
    expect(c.set("state", "two", "EX", 10, "NX")).toBe(null);
    expect(c.getdel("state")).toBe("one");
    expect(c.getdel("state")).toBe(null);
  } finally {
    runtime.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
