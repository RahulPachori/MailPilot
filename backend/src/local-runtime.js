import { DatabaseSync } from "node:sqlite";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";

export function createLocalRuntime(filename) {
  const db = new DatabaseSync(filename),
    bus = new EventEmitter(),
    queues = new Map();
  db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS jobs(queue TEXT,id TEXT,name TEXT,data TEXT,options TEXT,priority INTEGER,state TEXT,attempt INTEGER DEFAULT 0,ready INTEGER,result TEXT,error TEXT,expires INTEGER,PRIMARY KEY(queue,id));
 CREATE INDEX IF NOT EXISTS pending ON jobs(queue,state,priority,ready);
 CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT,expires INTEGER);`);
  function queue(name) {
    if (queues.has(name)) return queues.get(name);
    let handler,
      busy = false,
      timer;
    function getJob(id) {
      const row = db
        .prepare("SELECT * FROM jobs WHERE queue=? AND id=?")
        .get(name, id);
      return (
        row && {
          id: row.id,
          name: row.name,
          data: JSON.parse(row.data),
          returnvalue: JSON.parse(row.result || "null"),
          failedReason: row.error,
          getState: () => row.state,
        }
      );
    }
    async function poll() {
      if (busy) return;
      const now = Date.now();
      db.prepare("DELETE FROM jobs WHERE expires<=?").run(now);
      db.prepare("DELETE FROM kv WHERE expires<=?").run(now);
      const row = db
        .prepare(
          "SELECT * FROM jobs WHERE queue=? AND state='waiting' AND ready<=? ORDER BY priority,rowid LIMIT 1",
        )
        .get(name, now);
      if (!row) return;
      busy = true;
      const opts = JSON.parse(row.options);
      try {
        db.prepare("UPDATE jobs SET state='active' WHERE queue=? AND id=?").run(
          name,
          row.id,
        );
        const result = await handler(getJob(row.id));
        finish(
          "completed",
          opts.removeOnComplete,
          JSON.stringify(result ?? null),
          null,
        );
      } catch (error) {
        if (row.attempt + 1 < (opts.attempts || 1)) {
          const delay = (opts.backoff?.delay || 1000) * 2 ** row.attempt;
          db.prepare(
            "UPDATE jobs SET state='waiting',attempt=attempt+1,ready=? WHERE queue=? AND id=?",
          ).run(Date.now() + delay, name, row.id);
        } else finish("failed", opts.removeOnFail, null, error?.public ? error.message : "Job failed");
      } finally {
        busy = false;
      }
      function finish(state, retention, result, error) {
        if (retention === true)
          db.prepare("DELETE FROM jobs WHERE queue=? AND id=?").run(
            name,
            row.id,
          );
        else
          db.prepare(
            "UPDATE jobs SET state=?,result=?,error=?,expires=? WHERE queue=? AND id=?",
          ).run(
            state,
            result,
            error,
            Date.now() + 1000 * (retention?.age || 3600),
            name,
            row.id,
          );
      }
    }
    const q = {
      name,
      getJob,
      add(job, data, opts = {}) {
        const id = opts.jobId || randomUUID();
        db.prepare(
          "INSERT OR IGNORE INTO jobs(queue,id,name,data,options,priority,state,ready) VALUES(?,?,?,?,?,?,'waiting',?)",
        ).run(
          name,
          id,
          job,
          JSON.stringify(data),
          JSON.stringify(opts),
          opts.priority || 10,
          Date.now(),
        );
        return getJob(id);
      },
      getWorkers: () => (handler ? [name] : []),
      getActiveCount: () => Number(busy),
      setGlobalConcurrency(n) {
        if (n !== 1) throw Error("Local concurrency must be one");
      },
      start(fn) {
        handler = fn;
        db.prepare(
          "UPDATE jobs SET state='waiting' WHERE queue=? AND state='active'",
        ).run(name);
        timer = setInterval(
          () => poll().catch((e) => bus.emit("error", e)),
          200,
        );
        return bus;
      },
      stop() {
        clearInterval(timer);
        handler = null;
      },
    };
    queues.set(name, q);
    return q;
  }
  const coordination = {
    get(k) {
      return db.prepare("SELECT v FROM kv WHERE k=? AND expires>?").get(k, Date.now())?.v ?? null;
    },
    set(k, v, unit, n, condition) {
      db.prepare("DELETE FROM kv WHERE k=? AND expires<=?").run(k, Date.now());
      return db
        .prepare(
          (condition === "NX" ? "INSERT OR IGNORE" : "INSERT OR REPLACE") +
            " INTO kv VALUES(?,?,?)",
        )
        .run(k, v, Date.now() + n * (unit === "EX" ? 1000 : 1)).changes
        ? "OK"
        : null;
    },
    getdel(k) {
      const r = db
        .prepare("DELETE FROM kv WHERE k=? RETURNING v,expires")
        .get(k);
      return r && r.expires > Date.now() ? r.v : null;
    },
    eval(_script, _n, k, v) {
      return db.prepare("DELETE FROM kv WHERE k=? AND v=?").run(k, v).changes;
    },
    publish(channel, raw) {
      bus.emit("message", channel, raw);
    },
    duplicate() {
      return bus;
    },
  };
  bus.subscribe = () => {};
  return {
    queue,
    coordination,
    close() {
      for (const q of queues.values()) q.stop();
      db.close();
    },
  };
}
