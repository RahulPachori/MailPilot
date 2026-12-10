import { gemini, model, usesGemini } from "./gemini.js";
import {fileURLToPath} from "node:url";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { parse as cookies } from "cookie";
import { google } from "googleapis";
import { z } from "zod";
import { DateTime } from "luxon";
import {
  env,
  redis,
  localMode,
  connect,
  User,
  Mail,
  Item,
  Notice,
  Send,
  ai,
  opts,
  queueSync,
  log,
} from "./store.js";
import {
  authRoutes,
  identity,
  googleClient,
  disconnect,
  erase,
} from "./auth.js";
import { gmail, parseMessage, buildMessage, formatMailHtml, readMailBody } from "./gmail.js";
import { hash, nonce, fail } from "./core.js";
import { base, errors } from "./http.js";
import { ollama } from "./analysis.js";
import { chatProgressKey, chatRequest, mailboxChatVersion } from "./mail-chat.js";
import { weeklyChatRequest, weeklyChatVersion } from "./weekly-chat.js";
import { embeddingModel } from "./mail-chat-index.js";
import { mailRetentionDays } from "./mail-window.js";
import { mailBodyVersion } from "./mail-body.js";
await connect();
const app = base(env.ORIGIN, env.CALLBACK);
if (env.RENDER === "true") app.set("trust proxy", 1);
authRoutes(app);
for(const file of ["gemini.html","gemini-ui.js"])app.get("/"+file,(_r,s)=>s.sendFile(fileURLToPath(new URL("./"+file,import.meta.url))));

app.use("/api", async (req, res, next) => {
  req.owner = await identity(req.cookies);
  next();
});
const owner = (r) => ({ owner: r.owner });
async function must(query) {
  const result = await query;
  if (!result) throw fail(404, "Record unavailable");
  return result;
}
app.get("/api/me", async (r, s) =>
  s.json(
    await must(
      User.findById(r.owner).select(
        "email connected calendar timezone paused demo",
      ),
    ),
  ),
);
app.post("/api/disconnect", async (r, s) => {
  await disconnect(r.owner);
  s.sendStatus(204);
});
app.delete("/api/account", async (r, s) => {
  if (r.body?.confirm !== "DELETE") throw fail(400, "Confirm deletion");
  await erase(r.owner);
  s.sendStatus(204);
});
app.post("/api/sync", async (r, s) => {
  await queueSync(r.owner);
  s.sendStatus(202);
});
app.get("/api/status", async (r, s) => {
  const o = owner(r),
    u = await User.findById(r.owner);
  const cached = await Mail.countDocuments(o);
  s.json({
    lastSync: u.lastSync,
    error: u.syncError,
    historyComplete: !!(u.backfilled && u.mailWindowStart && u.mailBodyVersion === mailBodyVersion),
    cached,
    retentionDays: mailRetentionDays,
    semanticIndexed: await Mail.countDocuments({ ...o, chatEmbeddingModel: embeddingModel() }),
    stages: await Mail.aggregate([
      { $match: o },
      { $group: { _id: "$stage", count: { $sum: 1 } } },
    ]),
    indexed: await Mail.countDocuments({ ...o, "vector.0": { $exists: true } }),
  });
});
app.get("/api/ai/health", async (r, s) => {
  if(usesGemini()){
    let available=false,error;
    try{available=await gemini.health();}catch(e){error=e.public?e.message:"Cannot reach Gemini";}
    return s.json({provider:"gemini",model:model(),available,error,worker:(await ai.getWorkers()).length>0});
  }
  const tags = await ollama.healthCheck().catch(() => null),
    names = tags?.models.map((x) => x.name) || [];
  const installed = (n) => names.includes(n) || names.includes(n + ":latest");
  s.json({
    reachable: !!tags,
    generation: installed(env.OLLAMA_CHAT_MODEL),
    embedding: installed(env.OLLAMA_EMBEDDING_MODEL),
    worker: (await ai.getWorkers()).length > 0,
    busy: (await ai.getActiveCount()) > 0,
  });
});
app.patch("/api/settings", async (r, s) => {
  const update = z
    .object({
      paused: z.boolean().optional(),
      timezone: z
        .string()
        .refine((v) => {
          try {
            new Intl.DateTimeFormat("en", { timeZone: v });
            return true;
          } catch {
            return false;
          }
        })
        .optional(),
    })
    .strict()
    .parse(r.body);
  await User.updateOne({ _id: r.owner }, update);
  s.sendStatus(204);
});
const queryText = z.string().max(200);
app.get("/api/mail", async (r, s) => {
  const q = owner(r),
    p = r.query,
    labels = [];
  const folder = z
    .enum([
      "INBOX",
      "ALL",
      "SENT",
      "DRAFT",
      "STARRED",
      "IMPORTANT",
      "ARCHIVE",
      "SPAM",
      "TRASH",
    ])
    .default("INBOX")
    .parse(p.folder);
  if (folder === "ARCHIVE" || folder === "ALL")
    q.labels = {
      $nin:
        folder === "ALL"
          ? ["SPAM", "TRASH"]
          : ["INBOX", "TRASH", "SPAM", "SENT", "DRAFT"],
    };
  else labels.push(folder);
  if (p.label) labels.push(queryText.parse(p.label));
  if (p.unread === "true") labels.push("UNREAD");
  if (p.important === "true") labels.push("IMPORTANT");
  if (labels.length) q.labels = { ...q.labels, $all: labels };
  if (p.unread === "false")
    q.labels = { ...q.labels, $nin: [...(q.labels?.$nin || []), "UNREAD"] };
  if (p.category) q["analysis.category"] = queryText.parse(p.category);
  if (p.q) {
    const term = RegExp.escape(queryText.parse(p.q));
    q.$or = ["subject", "from", "body"].map((k) => ({
      [k]: { $regex: term, $options: "i" },
    }));
  }
  if (p.cursor) {
    let c;
    try {
      c = JSON.parse(Buffer.from(queryText.parse(p.cursor), "base64url"));
    } catch {
      throw fail(400, "Invalid cursor");
    }
    const [d, id] = z.tuple([z.iso.datetime(), z.string()]).parse(c);
    q.$and = [
      {
        $or: [
          { received: { $lt: new Date(d) } },
          { received: new Date(d), id: { $lt: id } },
        ],
      },
    ];
  }
  const n = z.coerce.number().int().min(1).max(100).default(30).parse(p.limit);
  const rows = await Mail.find(q)
    .select("-body -headers -hash -owner")
    .sort({ received: -1, id: -1 })
    .limit(n + 1)
    .lean();
  const more = rows.length > n;
  if (more) rows.pop();
  const last = rows.at(-1);
  s.json({
    rows,
    next: more
      ? Buffer.from(JSON.stringify([last.received, last.id])).toString(
          "base64url",
        )
      : null,
  });
});
async function messagePreview(g, id) {
  const { data } = await g.messages.get({
    userId: "me", id, format: "metadata", metadataHeaders: ["Subject", "From", "To"],
  });
  const headers = data.payload?.headers || [];
  const header = name => headers.find(value => value.name.toLowerCase() === name)?.value;
  return { subject: header("subject"), from: header("from"), to: header("to"), snippet: data.snippet, received: Number(data.internalDate) || undefined };
}
app.get("/api/mail/:id", async (r, s) => {
  const cached = await Mail.findOne({ ...owner(r), id: r.params.id }).lean();
  const live = cached ? null : await parseMessage(await gmail(r.owner), r.params.id);
  s.json({
    ...(cached || live.record),
    ...(cached && cached.bodyVersion !== mailBodyVersion && { body: "", snippet: "" }),
    ...(live && { html: formatMailHtml(live.html, { files: live.files }) }),
    cached: !!cached,
    items: (await Item.find({ ...owner(r), source: r.params.id }).lean())
      .map(item => attachMailSource(item, cached || live.record)),
  });
});
app.get("/api/mail/:id/html", async (r, s) => {
  s.json(await readMailBody(await gmail(r.owner), r.params.id, null, r.query.images === "1"));
});
app.get("/api/threads/:id", async (r, s) => {
  if ((await User.findById(r.owner)).demo)
    return s.json(await Mail.find({ ...owner(r), thread: r.params.id }));
  const g = await gmail(r.owner),
    { data } = await g.threads.get({
      userId: "me",
      id: r.params.id,
      format: "minimal",
    }),
    messages = [];
  for (const m of data.messages || [])
    messages.push((await parseMessage(g, m.id)).record);
  s.json(messages);
});
app.patch("/api/mail/:id/category", async (r, s) => {
  await must(
    Mail.findOneAndUpdate(
      { ...owner(r), id: r.params.id },
      { "analysis.category": z.string().min(1).max(40).parse(r.body.category) },
    ),
  );
  s.sendStatus(204);
});
app.get("/api/mail/:id/files/:index", async (r, s) => {
  const g = await gmail(r.owner),
    f = (await parseMessage(g, r.params.id)).files[
      z.coerce.number().int().nonnegative().parse(r.params.index)
    ];
  if (!f) throw fail(404, "Attachment unavailable");
  if (r.query.extract === "1") {
    if (f.contentType !== "application/pdf" || f.size > 3 * 1024 * 1024)
      throw fail(422, "Choose a PDF under 3 MiB");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await getDocument({
      data: new Uint8Array(f.content),
      isEvalSupported: false,
      useSystemFonts: false,
    }).promise;
    try {
      const pages = [];
      for (let n = 1; n <= Math.min(10, doc.numPages); n++)
        pages.push(
          (await (await doc.getPage(n)).getTextContent()).items
            .map((x) => x.str)
            .join(" ")
            .slice(0, 10000),
        );
      return s.json({ pages, totalPages: doc.numPages });
    } finally {
      await doc.destroy();
    }
  }
  s.attachment(f.filename || "attachment")
    .type("application/octet-stream")
    .send(f.content);
});
app.get("/api/labels", async (r, s) =>
  s.json(
    (await (await gmail(r.owner)).labels.list({ userId: "me" })).data.labels,
  ),
);
app.post("/api/mail/:id/action", async (r, s) => {
  const g = await gmail(r.owner),
    p = { userId: "me", id: r.params.id };
  const { action, label } = z
    .object({
      action: z.enum([
        "archive",
        "trash",
        "restore",
        "read",
        "unread",
        "star",
        "unstar",
        "addLabel",
        "removeLabel",
      ]),
      label: z.string().min(1).optional(),
    })
    .parse(r.body);
  let result;
  if (action === "trash" || action === "restore")
    result = await g.messages[action === "trash" ? "trash" : "untrash"](p);
  else {
    const map = {
      archive: ["removeLabelIds", "INBOX"],
      read: ["removeLabelIds", "UNREAD"],
      unread: ["addLabelIds", "UNREAD"],
      star: ["addLabelIds", "STARRED"],
      unstar: ["removeLabelIds", "STARRED"],
      addLabel: ["addLabelIds", label],
      removeLabel: ["removeLabelIds", label],
    };
    const [key, value] = map[action];
    if (!value) throw fail(422, "Label required");
    result = await g.messages.modify({ ...p, requestBody: { [key]: [value] } });
  }
  await Mail.updateOne(
    { ...owner(r), id: p.id },
    { labels: result.data.labelIds || [] },
  );
  s.json(result.data);
});
app.get("/api/drafts", async (r, s) => {
  const g = await gmail(r.owner);
  const preview = r.query.preview === "1";
  const { data } = await g.drafts.list({ userId: "me", pageToken: r.query.page, maxResults: preview ? 10 : 30 });
  if (!preview) return s.json(data);
  const drafts = await Promise.all((data.drafts || []).map(async draft => {
    try {
      return { ...draft, ...await messagePreview(g, draft.message.id) };
    } catch {
      return draft;
    }
  }));
  s.json({ ...data, drafts });
});
app.get("/api/drafts/:id", async (r, s) => {
  const g = await gmail(r.owner),
    d = await g.drafts.get({
      userId: "me",
      id: r.params.id,
      format: "minimal",
    });
  s.json({
    id: d.data.id,
    message: (await parseMessage(g, d.data.message.id)).record,
  });
});
app.post("/api/drafts", async (r, s) =>
  s.status(201).json(
    (
      await (
        await gmail(r.owner)
      ).drafts.create({
        userId: "me",
        requestBody: { message: await buildMessage(r.owner, r.body, { allowIncomplete: true }) },
      })
    ).data,
  ),
);
app.put("/api/drafts/:id", async (r, s) => {
  const g = await gmail(r.owner);
  const draft = await g.drafts.get({ userId: "me", id: r.params.id, format: "minimal" });
  const original = await parseMessage(g, draft.data.message.id);
  const { data } = await g.drafts.update({
    userId: "me", id: r.params.id,
    requestBody: { message: await buildMessage(r.owner, r.body, { original, allowIncomplete: true }) },
  });
  s.json(data);
});
app.delete("/api/drafts/:id", async (r, s) => {
  await (await gmail(r.owner)).drafts.delete({ userId: "me", id: r.params.id });
  s.sendStatus(204);
});
app.post("/api/send", async (r, s) => {
  if (r.body.confirm !== true)
    throw fail(422, "Explicit send confirmation required");
  const key = z.string().uuid().parse(r.get("Idempotency-Key")),
    g = await gmail(r.owner),
    draft = r.body.draftId && z.string().parse(r.body.draftId);
  const message = draft ? null : await buildMessage(r.owner, r.body);
  try {
    await Send.create({ ...owner(r), key, state: "pending" });
  } catch (e) {
    if (e.code !== 11000) throw e;
    const old = await Send.findOne({ ...owner(r), key });
    return s
      .status(old.state === "sent" ? 200 : 409)
      .json({ state: old.state, result: old.result });
  }
  try {
    const result = draft
      ? await g.drafts.send(
          { userId: "me", requestBody: { id: draft } },
          { retry: false },
        )
      : await g.messages.send(
          { userId: "me", requestBody: message },
          { retry: false },
        );
    await Send.updateOne(
      { ...owner(r), key },
      { state: "sent", result: result.data },
    );
    s.json(result.data);
  } catch {
    await Send.updateOne({ ...owner(r), key }, { state: "unknown" });
    throw fail(
      502,
      "Unknown send outcome. Check Gmail Sent before taking further action.",
    );
  }
});
app.post(["/api/mailbox/gemini-chat", "/api/mailbox/questions", "/api/mailbox/weekly-chat", "/api/mailbox/chat", "/api/ai/chat"], async (r, s) => {
  const data = { ...weeklyChatRequest.parse(r.body), ...owner(r), requestedAt: new Date().toISOString() };
  const job = await ai.add("weekly-chat", data, { ...opts, priority: 1, attempts: 1 });
  s.status(202).json({ jobId: job.id, version: weeklyChatVersion });
});
app.post("/api/ai/:task", async (r, s) => {
  const name = z
      .enum(["analyze", "search", "ask", "reply"])
      .parse(r.params.task),
    data = owner(r);
  if (usesGemini() && (name === "ask" || name === "search")) {
    const input = chatRequest.parse({
      question: r.body?.q, earlierQuestions: r.body?.earlierQuestions,
      cloudConsent: name === "search" ? "gemini" : r.body?.cloudConsent,
    });
    const job = await ai.add("chat", { ...data, ...input, localSearch: name === "search", requestedAt: new Date().toISOString() }, { ...opts, priority: 1, attempts: 1 });
    return s.status(202).json({ jobId: job.id, version: mailboxChatVersion });
  }
  if (["analyze", "reply"].includes(name)) {
    data.id = z.string().min(1).parse(r.body.id);
    await must(Mail.exists({ ...data }));
    data.manual = true;
  } else data.q = z.string().min(1).max(300).parse(r.body.q);
  if(usesGemini() && !(await User.findById(r.owner)).demo){
    if(!["analyze","reply"].includes(name))throw fail(400,"Use keyword search via /api/mail?q=...");
    if(r.body.cloudConsent!=="gemini")throw fail(400,"Select and confirm an email at /gemini.html");
    data.cloudConsent="gemini";
  }
  const j = await ai.add(name, data, { ...opts, priority: 1, attempts: 1 });
  s.status(202).json({ jobId: j.id });
});
app.get("/api/jobs/:id", async (r, s) => {
  const j = await ai.getJob(r.params.id);
  if (!j || j.data.owner !== r.owner) throw fail(404, "Unknown job");
  const state = await j.getState();
  const progress = ["chat", "weekly-chat"].includes(j.name) && state === "active"
    ? JSON.parse(await redis.get(chatProgressKey(j.id)) || "null") : undefined;
  s.json({
    state,
    progress,
    result: j.returnvalue,
    error: j.failedReason,
  });
});
const reminder = z
  .object({
    title: z.string().min(1).max(240),
    description: z.string().max(2000).optional(),
    type: z.string().max(80).optional(),
    priority: z.enum(["HIGH", "MEDIUM", "LOW"]).optional(),
    dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
    dateOnly: z.iso.date().nullable().optional(),
    notifyAt: z.iso.datetime({ offset: true }).nullable().optional(),
    source: z.string().optional(),
    status: z
      .enum(["PENDING", "COMPLETED", "SNOOZED", "CANCELLED", "SUPERSEDED"])
      .optional(),
    needsReview: z.boolean().optional(),
  })
  .strict();
function attachMailSource(item, mail) {
  if (!mail) return item;
  return {
    ...item,
    sourceSubject: item.sourceSubject || mail.subject,
    sourceReceived: item.sourceReceived || mail.received,
    sender: item.sender || mail.from,
  };
}
async function withMailSources(owner, items) {
  const ids = [...new Set(items.filter(item => item.source && !item.sourceSubject).map(item => item.source))];
  if (!ids.length) return items;
  const mails = await Mail.find({ owner, id: { $in: ids } }).select("id subject from received").lean();
  const byId = new Map(mails.map(mail => [mail.id, mail]));
  return items.map(item => attachMailSource(item, byId.get(item.source)));
}
app.get("/api/reminders", async (r, s) => {
  const q = { ...owner(r), kind: "reminder" },
    p = r.query;
  for (const k of ["priority", "status", "type"])
    if (p[k]) q[k] = queryText.parse(p[k]);
  const dateFilters = [];
  const zone = p.from || p.until || ["upcoming", "overdue"].includes(p.group)
    ? (await User.findById(r.owner)).timezone
    : null;
  if (p.from || p.until) {
    const timeBounds = {},
      dayBounds = {};
    for (const [field, op] of [
      ["from", "$gte"],
      ["until", "$lte"],
    ]) {
      if (!p[field]) continue;
      const day = z.iso.date().safeParse(p[field]);
      if (day.success) {
        const localDay = DateTime.fromISO(day.data, { zone });
        timeBounds[op] = (field === "until" ? localDay.endOf("day") : localDay.startOf("day")).toJSDate();
        dayBounds[op] = day.data;
      } else {
        timeBounds[op] = z.coerce.date().parse(p[field]);
        dayBounds[op] = timeBounds[op].toISOString().slice(0, 10);
      }
    }
    dateFilters.push({
      $or: [{ dueAt: timeBounds }, { dueAt: null, dateOnly: dayBounds }],
    });
  }
  if (p.group === "review") q.needsReview = true;
  if (["upcoming", "overdue"].includes(p.group)) {
    dateFilters.push({ status: { $in: ["PENDING", "SNOOZED"] } });
    q.needsReview = { $ne: true };
    const op = p.group === "overdue" ? "$lt" : "$gte",
      today = DateTime.now()
        .setZone(zone)
        .toISODate();
    dateFilters.push({
      $or: [
        { dueAt: { [op]: new Date() } },
        { dueAt: null, dateOnly: { [op]: today, $type: "string" } },
      ],
    });
  }
  if (dateFilters.length) q.$and = dateFilters;
  if (p.group === "completed") q.status = "COMPLETED";
  const dir = p.sort === "nearest" ? 1 : -1;
  s.json(
    await withMailSources(r.owner, await Item.aggregate([
      { $match: q },
      {
        $set: {
          sortDate: {
            $ifNull: [
              "$dueAt",
              {
                $convert: {
                  input: "$dateOnly",
                  to: "date",
                  onError: null,
                  onNull: null,
                },
              },
            ],
          },
          rank: { $indexOfArray: [["HIGH", "MEDIUM", "LOW"], "$priority"] },
        },
      },
      { $set: { unknown: { $eq: ["$sortDate", null] } } },
      {
        $sort: {
          unknown: 1,
          ...(p.sort === "priority" ? { rank: 1 } : {}),
          sortDate: dir,
          _id: 1,
        },
      },
      {
        $skip: z.coerce.number().int().nonnegative().default(0).parse(p.offset),
      },
      { $limit: 100 },
    ])),
  );
});
app.post("/api/reminders", async (r, s) => {
  const v = reminder.parse(r.body);
  if (v.source) await must(Mail.exists({ ...owner(r), id: v.source }));
  s.status(201).json(
    await Item.create({
      ...owner(r),
      key: nonce(),
      kind: "reminder",
      type: "TASK",
      priority: "MEDIUM",
      status: "PENDING",
      ...v,
      datePrecision: v.dueAt
        ? "DATETIME"
        : v.dateOnly
          ? "DATE_ONLY"
          : "UNKNOWN",
    }),
  );
});
app.patch("/api/reminders/:id", async (r, s) => {
  const v = reminder.partial().parse(r.body);
  if (v.source) await must(Mail.exists({ ...owner(r), id: v.source }));
  if (
    v.status === "SNOOZED" &&
    (!v.notifyAt || new Date(v.notifyAt) <= new Date())
  )
    throw fail(422, "Future notifyAt required");
  if (v.dueAt !== undefined || v.dateOnly !== undefined) {
    v.datePrecision = v.dueAt
      ? "DATETIME"
      : v.dateOnly
        ? "DATE_ONLY"
        : "UNKNOWN";
    v.dueAt ??= null;
    v.dateOnly ??= null;
    v.endAt = null;
    v.endDateOnly = null;
  }
  s.json(
    await must(
      Item.findOneAndUpdate(
        { ...owner(r), _id: r.params.id, kind: "reminder" },
        v,
        { new: true },
      ),
    ),
  );
});
app.post("/api/reminders/:id/calendar", async (r, s) => {
  const item = await must(
      Item.findOne({ ...owner(r), _id: r.params.id, kind: "reminder" }),
    ),
    u = await User.findById(r.owner);
  if (
    !u.calendar ||
    item.needsReview ||
    !item.dueAt ||
    ["CANCELLED", "SUPERSEDED"].includes(item.status)
  )
    throw fail(409, "Calendar consent and a confirmed date/time required");
  const end = z.coerce.date().parse(r.body.endAt);
  if (end <= item.dueAt) throw fail(422, "End must follow start");
  const cal = google.calendar({
      version: "v3",
      auth: await googleClient(r.owner),
    }),
    id = hash(item.id);
  try {
    await cal.events.insert({
      calendarId: "primary",
      requestBody: {
        id,
        summary: item.title,
        start: { dateTime: item.dueAt.toISOString() },
        end: { dateTime: end.toISOString() },
      },
    });
  } catch (e) {
    if (e.code !== 409) throw e;
  }
  await item.updateOne({ calendarId: id });
  s.json({ id });
});
app.get("/api/insights", async (r, s) => {
  const filter = { ...owner(r), kind: "insight" };
  if (r.query.view === "key-points") {
    const points = await Item.aggregate([
      { $match: { ...filter, source: { $type: "string", $ne: "" }, priority: { $in: ["HIGH", "MEDIUM"] } } },
      { $sort: { priority: 1, createdAt: 1, _id: 1 } },
      { $group: { _id: "$source", point: { $first: "$$ROOT" } } },
      { $replaceWith: "$point" },
      { $set: { mailDate: { $ifNull: ["$sourceReceived", "$createdAt"] } } },
      { $sort: { priority: 1, mailDate: -1, _id: -1 } },
      { $limit: 10 },
      { $project: { mailDate: 0 } },
    ]);
    return s.json(await withMailSources(r.owner, points));
  }
  s.json(await withMailSources(r.owner, await Item.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(z.coerce.number().int().nonnegative().default(0).parse(r.query.offset))
      .limit(100).lean()));
});
app.get("/api/followups", async (r, s) =>
  s.json(
    await Mail.find({
      ...owner(r),
      "analysis.replyRequired": true,
      labels: { $nin: ["SENT", "TRASH"] },
    })
      .select("id subject from received thread")
      .sort({ received: -1 })
      .limit(100),
  ),
);
app.get("/api/notifications", async (r, s) =>
  s.json(await Notice.find(owner(r)).sort({ createdAt: -1 }).limit(100)),
);
app.patch("/api/notifications/:id", async (r, s) => {
  await must(
    Notice.findOneAndUpdate({ ...owner(r), _id: r.params.id }, { read: true }),
  );
  s.sendStatus(204);
});
app.get("/api/analytics", async (r, s) =>
  s.json(
    await Mail.aggregate([
      { $match: owner(r) },
      {
        $group: {
          _id: {
            category: "$analysis.category",
            priority: "$analysis.priority",
            stage: "$stage",
          },
          count: { $sum: 1 },
        },
      },
    ]),
  ),
);
app.use(errors);
const server = createServer(app),
  io = new Server(server, {
    cors: { origin: env.ORIGIN, credentials: true },
    allowRequest: (req, done) =>
      done(null, !req.headers.origin || req.headers.origin === env.ORIGIN),
  });
io.use(async (sock, next) => {
  try {
    sock.data.owner = await identity(
      cookies(sock.request.headers.cookie || ""),
    );
    next();
  } catch {
    next(Error("Unauthorized"));
  }
});
io.on("connection", (sock) => {
  sock.join(sock.data.owner);
  const timer = setInterval(async () => {
    try {
      await identity(cookies(sock.request.headers.cookie || ""));
    } catch {
      sock.disconnect(true);
    }
  }, 15000);
  sock.on("disconnect", () => clearInterval(timer));
});
const sub = redis.duplicate();
await sub.subscribe("mailpilot-events");
sub.on("message", (_, raw) => {
  const m = JSON.parse(raw);
  io.to(m.owner).emit(m.event, m.data);
});
const host = env.HOST || (env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1");
server.listen(Number(env.PORT || 4000), host, async () => {
  if (localMode) await import("./worker.js");
  log.info({ address: server.address() }, "MailPilot API ready");
});
