import { google } from "googleapis";
import { simpleParser } from "mailparser";
import sanitizeHtml from "sanitize-html";
import Composer from "nodemailer/lib/mail-composer/index.js";
import { z } from "zod";
import { googleClient } from "./auth.js";
import { hash, fail, normalize } from "./core.js";
import { env, User, Mail, Item, emit } from "./store.js";
import { indexBody, isVerificationMail } from "./mail-chat-index.js";
import { mailExpiry, mailboxTime, retentionWindow } from "./mail-window.js";
import { mailBodyVersion, stripMailComments } from "./mail-body.js";
export async function gmail(owner) {
  return google.gmail({ version: "v1", auth: await googleClient(owner) }).users;
}
export function formatMailHtml(html, { files = [], showImages = false } = {}) {
  if (!html) return null;
  const cid = new Map(files.filter(file => file.contentId).map(file => [file.contentId, file]));
  let remaining = 2 * 1024 * 1024;
  const length = [/^\d{1,4}(px|%)$/i, /^auto$/i];
  const color = [/^#[0-9a-f]{3,8}$/i, /^[a-z]{3,20}$/i, /^rgba?\([\d.,%\s]+\)$/i];
  const markup = sanitizeHtml(stripMailComments(html), {
    nonTextTags: ["script", "style", "textarea", "option", "select", "head", "title", "template", "noscript", "iframe", "svg", "object", "mail-hidden"],
    allowedTags: [
      "a", "abbr", "b", "blockquote", "br", "caption", "center", "code", "dd", "del", "div",
      "dl", "dt", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li",
      "ol", "p", "pre", "s", "small", "span", "strong", "sub", "sup", "table", "tbody",
      "td", "tfoot", "th", "thead", "tr", "u", "ul",
    ],
    allowedAttributes: {
      "*": ["dir", "lang", "style", "title", "align"],
      a: ["href", "target", "rel"],
      img: ["src", "alt", "width", "height", "loading", "referrerpolicy"],
      span: ["data-mail-image"],
      table: ["width", "cellpadding", "cellspacing", "role"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan", "scope"],
    },
    allowedStyles: {
      "*": {
        "text-align": [/^(left|right|center|justify|start|end)$/i],
        "font-weight": [/^(normal|bold|[1-9]00)$/i],
        "font-style": [/^(normal|italic|oblique)$/i],
        "text-decoration": [/^(none|underline|line-through)$/i],
        "color": color,
        "background-color": color,
        "background": color,
        "font-size": length,
        "line-height": [...length, /^\d(?:\.\d{1,2})?$/],
        "width": length,
        "max-width": length,
        "padding": [/^(?:\d{1,3}px|0)(?:\s+(?:\d{1,3}px|0)){0,3}$/i],
        "margin": [/^(?:\d{1,3}px|auto|0)(?:\s+(?:\d{1,3}px|auto|0)){0,3}$/i],
        "border-radius": length,
        "display": [/^(inline|inline-block|block|table|table-cell)$/i],
      },
    },
    allowedSchemes: ["https", "http", "mailto"],
    allowedSchemesByTag: { img: ["https", "data"] },
    allowProtocolRelative: false,
    transformTags: {
      "*": (tagName, attribs) => {
        const style = attribs.style || "";
        const hidden = "hidden" in attribs
          || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|mso-hide\s*:\s*all|opacity\s*:\s*0(?:\.0+)?|font-size\s*:\s*0(?:px|pt|em)?)\s*(?:!important\s*)?(?:;|$)/i.test(style)
          || (/\boverflow\s*:\s*hidden/i.test(style) && /\b(?:max-)?height\s*:\s*0(?:px)?\s*(?:!important\s*)?(?:;|$)/i.test(style));
        return hidden ? { tagName: "mail-hidden", attribs: {} } : { tagName, attribs };
      },
      img: (_tag, attributes) => {
        const { src = "", alt = "", width, height } = attributes;
        const file = src.startsWith("cid:") && cid.get("<" + src.slice(4) + ">");
        const remote = /^https:\/\//i.test(src);
        if (remote && width && height && Number(width) <= 2 && Number(height) <= 2)
          return { tagName: "span", attribs: {} };
        const raster = file && /^image\/(png|jpeg|gif|webp)$/i.test(file.contentType)
          && file.content.length <= remaining;
        if (!raster && !(remote && showImages)) {
          return { tagName: "span", attribs: remote ? { "data-mail-image": "blocked" } : {}, text: alt };
        }
        if (raster) remaining -= file.content.length;
        return { tagName: "img", attribs: {
          src: raster ? "data:" + file.contentType + ";base64," + file.content.toString("base64") : src,
          alt, ...(/^\d{1,4}$/.test(width) && { width }), ...(/^\d{1,4}$/.test(height) && { height }),
          loading: "lazy", referrerpolicy: "no-referrer",
        } };
      },
      a: (_tag, attributes) => {
        const href = /^(https?:\/\/|mailto:)/i.test(attributes.href || "") ? attributes.href : undefined;
        return href
          ? { tagName: "a", attribs: { ...attributes, href, target: "_blank", rel: "noopener noreferrer" } }
          : { tagName: "span", attribs: attributes };
      },
    },
  }).trim();
  return /<img\b|data-mail-image=/.test(markup) ||
    markup.replace(/<[^>]*>/g, "").replace(/&nbsp;|&#160;/gi, "").trim() ? markup : null;
}

async function visibleMailText(html) {
  const markup = formatMailHtml(html);
  if (!markup) return "";
  const mime = await simpleParser("Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" + Buffer.from(markup).toString("base64"), {
    skipImageLinks: true, keepCidLinks: true,
  });
  return stripMailComments(mime.text || "").replace(/\r\n/g, "\n");
}

export async function readMailBody(g, id, message, showImages) {
  const parsed = message || await parseMessage(g, id);
  let { html } = parsed;
  let text = parsed.record.body;
  if (!html) {
    const { data } = await g.messages.get({ userId: "me", id, format: "full" });
    function* parts(part) {
      if (!part || part.filename) return;
      yield part;
      for (const child of part.parts || []) yield* parts(child);
    }
    for (const part of parts(data.payload)) {
      const htmlPart = part.mimeType === "text/html" && !html;
      const textPart = part.mimeType === "text/plain" && !text.trim();
      if (!htmlPart && !textPart) continue;
      let encoded = part.body?.data;
      if (!encoded && part.body?.attachmentId) {
        const result = await g.messages.attachments.get({ userId: "me", messageId: id, id: part.body.attachmentId });
        encoded = result.data.data;
      }
      if (!encoded) continue;
      const contentType = part.headers?.find(header => header.name.toLowerCase() === "content-type")?.value || "";
      const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] || "utf-8";
      const bytes = Buffer.from(encoded, "base64url");
      let content;
      try { content = new TextDecoder(charset).decode(bytes); }
      catch { content = bytes.toString("utf8"); }
      if (htmlPart) html = content.trim() || null;
      else text = content.replace(/\r\n/g, "\n");
    }
  }
  if (html && !parsed.html) text = await visibleMailText(html);
  else if (!html) text = stripMailComments(text);
  return { html: formatMailHtml(html, { files: parsed.files, showImages }), text };
}
export async function parseMessage(g, id) {
  const { data } = await g.messages.get({ userId: "me", id, format: "raw" });
  const mime = await simpleParser(Buffer.from(data.raw, "base64url"), {
    skipImageLinks: true,
    skipTextToHtml: true,
    keepCidLinks: true,
  });
  const html = typeof mime.html === "string" && mime.html.trim() ? mime.html : null;
  const body = html ? await visibleMailText(html) : stripMailComments(mime.text || "").replace(/\r\n/g, "\n");
  const headers = {
    messageId: mime.messageId,
    references: mime.references,
    replyTo: mime.replyTo?.value?.map((x) => x.address),
    from: mime.from?.value?.map((x) => x.address),
    to: mime.to?.value?.map((x) => x.address),
    cc: mime.cc?.value?.map((x) => x.address),
    bcc: mime.bcc?.value?.map((x) => x.address),
    inReplyTo: mime.inReplyTo,
  };
  const record = {
    id,
    thread: data.threadId,
    labels: data.labelIds || [],
    received: new Date(Number(data.internalDate)),
    subject: mime.subject || "",
    from: mime.from?.text || "",
    to: mime.to?.text || "",
    cc: mime.cc?.text || "",
    snippet: data.snippet,
    body,
    bodyVersion: mailBodyVersion,
    hasHtml: !!html,
    headers,
    attachments: mime.attachments.map((a, index) => ({
      index,
      name: a.filename || "attachment",
      type: a.contentType,
      size: a.size,
    })),
    hash: hash(
      JSON.stringify([
        mailBodyVersion,
        mime.subject,
        mime.from?.text,
        data.internalDate,
        normalize(body),
      ]),
    ),
  };
  return { record, files: mime.attachments, html };
}
export async function ingest(owner, g, id, generation, window) {
  let record;
  try {
    const parsed = await parseMessage(g, id);
    record = parsed.record;
    if (window && !(+record.received >= +window.start && +record.received < +window.end)) return;
    if (!record.body.trim()) {
      const { text } = await readMailBody(g, id, parsed);
      record.body = text;
    }
  } catch (e) {
    if (e.code === 404) {
      await remove(owner, id);
      return;
    }
    throw e;
  }
  const old = await Mail.findOne({ owner, id }).select("hash +chatPassages");
  const changed = old?.hash !== record.hash;
  if (window) record.expiresAt = mailExpiry(record.received, window.now.zoneName);
  if (changed || !old.chatPassages) {
    record.chatPassages = isVerificationMail(record) ? [] : indexBody(record.body);
    record.chatEmbeddingModel = null;
  }
  if (changed) {
    record.stage = "pending";
    record.analysis = {};
    record.vector = [];
  }
  await Mail.updateOne(
    { owner, id },
    { $set: { ...record, generation } },
    { upsert: true },
  );
}
async function remove(owner, id) {
  await Mail.deleteOne({ owner, id });
  await Item.deleteMany({ owner, source: id, status: "PENDING" });
}
export async function synchronize(owner) {
  const u = await User.findById(owner);
  if (!u?.connected) return;
  const window = retentionWindow(u.timezone || env.TIMEZONE);
  await Mail.deleteMany({ owner, received: { $lt: window.start.toJSDate() } });
  const g = await gmail(owner),
    batch = Math.max(1, Math.min(100, Number(env.BATCH_SIZE) || 20));
  if (!u.history || u.mailWindowZone !== window.now.zoneName || !u.mailWindowStart || u.mailBodyVersion !== mailBodyVersion) {
    u.history = (await g.getProfile({ userId: "me" })).data.historyId;
    u.generation = hash(String(Date.now()));
    u.page = null;
    u.backfilled = false;
    u.mailWindowZone = window.now.zoneName;
    u.mailWindowStart = window.start.toJSDate();
    u.mailBodyVersion = mailBodyVersion;
    await u.save();
  }
  let token,
    checkpoint = u.history;
  do {
    let data;
    try {
      ({ data } = await g.history.list({
        userId: "me",
        startHistoryId: u.history,
        pageToken: token,
        maxResults: 100,
      }));
    } catch (e) {
      if (e.code !== 404) throw e;
      await User.updateOne(
        { _id: owner },
        { history: null, page: null, backfilled: false },
      );
      return;
    }
    const ids = new Set();
    for (const h of data.history || [])
      for (const field of [
        "messagesAdded",
        "messagesDeleted",
        "labelsAdded",
        "labelsRemoved",
      ])
        for (const v of h[field] || []) ids.add(v.message.id);
    for (const id of ids) await ingest(owner, g, id, u.generation, window);
    token = data.nextPageToken;
    checkpoint = data.historyId;
  } while (token);
  await User.updateOne({ _id: owner }, { history: checkpoint });
  const budget = u.page ? batch : 100;
  const snapshotStart = mailboxTime(u.mailWindowZone, u.mailWindowStart);
  const q = "after:" + (snapshotStart.toSeconds() - 1);
  for (let n = 0; n < budget && !u.backfilled; n += batch) {
    const { data } = await g.messages.list({
      userId: "me",
      includeSpamTrash: true,
      q,
      maxResults: Math.min(batch, budget - n),
      pageToken: u.page || undefined,
    });
    for (const m of data.messages || [])
      await ingest(owner, g, m.id, u.generation, window);
    u.page = data.nextPageToken || null;
    u.backfilled = !u.page;
    await User.updateOne(
      { _id: owner },
      { page: u.page, backfilled: u.backfilled },
    );
    await emit(owner, "sync.progress", {
      processed: (data.messages || []).length,
    });
  }
  if (u.backfilled) await Mail.deleteMany({ owner, generation: { $ne: u.generation } });
  await User.updateOne(
    { _id: owner },
    { lastSync: new Date(), syncError: null },
  );
  await emit(owner, "sync.complete", {});
}
const address = z.string().email().max(254);
export const compose = z.object({
  mode: z.enum(["compose", "reply", "replyAll", "forward"]).default("compose"),
  source: z.string().optional(),
  to: z.array(address).max(100).default([]),
  cc: z.array(address).max(100).default([]),
  bcc: z.array(address).max(100).default([]),
  subject: z
    .string()
    .max(998)
    .regex(/^[^\r\n]*$/)
    .default(""),
  text: z.string().max(200000),
  files: z
    .array(
      z.object({
        name: z
          .string()
          .min(1)
          .max(200)
          .regex(/^[^\r\n/\\]*$/),
        base64: z.string().base64().max(7000000),
      }),
    )
    .max(8)
    .default([]),
});
export async function buildMessage(owner, input, { original, allowIncomplete = false } = {}) {
  const b = compose.parse(input),
    user = await User.findById(owner);
  let { to, cc, subject, text } = b,
    threadId,
    inReplyTo,
    references;
  if (original) {
    threadId = original.record.thread;
    inReplyTo = original.record.headers.inReplyTo;
    references = original.record.headers.references;
  }
  if (b.mode !== "compose") {
    const m = await Mail.findOne({ owner, id: b.source }) ||
      (b.source && (await parseMessage(await gmail(owner), b.source)).record);
    if (!m) throw fail(404, "Source message missing");
    if (b.mode === "forward") {
      subject = "Fwd: " + m.subject;
      text +=
        "\n\n---------- Forwarded message ----------\nFrom: " +
        m.from +
        "\nSubject: " +
        m.subject +
        "\n\n" +
        m.body;
    } else {
      threadId = m.thread;
      subject = m.subject;
      inReplyTo = m.headers?.messageId;
      references = [].concat(m.headers?.references || [], inReplyTo || []);
      to = m.headers?.replyTo?.length
        ? m.headers.replyTo
        : m.headers?.from || [];
      if (b.mode === "replyAll")
        cc = [
          ...new Set([...cc, ...(m.headers?.to || []), ...(m.headers?.cc || [])]),
        ].filter(
          (x) =>
            x.toLowerCase() !== user.email.toLowerCase() && !to.includes(x),
        );
    }
  }
  if (!allowIncomplete && !to.length && !cc.length && !b.bcc.length)
    throw fail(422, "Recipient required");
  const keep = original ? z.array(z.number().int().nonnegative()).max(original.files.length)
    .default([]).parse(input.keepFiles) : [];
  const retained = [...new Set(keep)].map(index => {
    const attachment = original.files[index];
    if (!attachment) throw fail(422, "Unknown draft attachment");
    return { filename: attachment.filename || "attachment", content: attachment.content, contentType: attachment.contentType };
  });
  if (b.files.reduce((n, x) => n + x.base64.length, 0) + retained.reduce((n, x) => n + 4 * Math.ceil(x.content.length / 3), 0) > 7000000)
    throw fail(413, "Combined attachment limit is 5 MiB");
  const compiled = new Composer({
    from: user.email,
    to,
    cc,
    bcc: b.bcc,
    keepBcc: true,
    subject,
    text,
    inReplyTo,
    references,
    attachments: [...retained, ...b.files.map((x) => ({
      filename: x.name,
      content: Buffer.from(x.base64, "base64"),
    }))],
    disableFileAccess: true,
    disableUrlAccess: true,
  }).compile();
  compiled.keepBcc = true;
  const raw = await compiled.build();
  return { raw: raw.toString("base64url"), threadId };
}
