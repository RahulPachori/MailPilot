export const usesMailboxProxy = Boolean(import.meta.env.VITE_RENDER_BACKEND_URL?.trim());
export const apiOrigin = usesMailboxProxy ? window.location.origin
  : import.meta.env.VITE_API_ORIGIN || "http://localhost:4000";
let refresh;
export function refreshSession() {
  refresh ??= request("/auth/refresh", { method: "POST" }, false).finally(() => {
    refresh = undefined;
  });
  return refresh;
}

export async function request(path, { method = "GET", body, signal, headers } = {}, retry = true) {
  const response = await fetch(apiOrigin + path, {
    method, signal, credentials: "include",
    headers: {
      ...(method !== "GET" && { "X-MailPilot": "1" }),
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401 && retry) {
    await refreshSession();
    return request(path, { method, body, signal, headers }, false);
  }
  const result = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error(result?.error || `Request failed (${response.status})`), {
      status: response.status,
    });
  }
  return result;
}

const quote = "Please submit your portfolio by Friday at 5 PM.";
const received = new Date().toISOString();
const example = {
  id: "portfolio", subject: "Portfolio review deadline", from: "Nina Patel <nina@example.test>",
  thread: "portfolio-thread", headers: { from: ["nina@example.test"] },
  hasHtml: true,
  received, body: `Hi,

${quote}
Include links to two projects and a short description of your role on each.

Thanks,
Nina`,
  snippet: quote, labels: ["INBOX", "UNREAD"],
};
const friday = new Date(received);
friday.setDate(friday.getDate() + ((5 - friday.getDay() + 7) % 7 || 7));
friday.setHours(17, 0, 0, 0);
const reminder = {
  _id: "portfolio-deadline", source: example.id, kind: "reminder",
  title: "Submit your portfolio", sourceQuote: quote,
  sourceReceived: received, sourceSubject: example.subject, sender: example.from,
  dateText: "Friday at 5 PM",
  dueAt: friday.toISOString(),
  status: "PENDING",
  priority: "HIGH",
  type: "TASK",
};
const insight = {
  _id: "portfolio-requirements", source: example.id, kind: "insight",
  title: "Include two projects with links and a short description of your role in each", sourceQuote: "Include links to two projects and a short description of your role on each.",
  sourceReceived: received, sourceSubject: example.subject, sender: example.from,
};
let demoJobStarted = 0;
const demoChatJobs = new Map();
const loadDrafts = () => JSON.parse(sessionStorage.getItem("mailpilot-demo-drafts") || "{}");
const saveDrafts = drafts => sessionStorage.setItem("mailpilot-demo-drafts", JSON.stringify(drafts));
const sampleLabels = () => JSON.parse(sessionStorage.getItem("mailpilot-demo-labels") || JSON.stringify(example.labels));
const done = () => sessionStorage.getItem("mailpilot-demo-analyzed") === "true";
const demoItems = () => JSON.parse(sessionStorage.getItem("mailpilot-demo-reminders") || "{}");
const sampleReminders = () => Object.values({ ...(done() && { [reminder._id]: reminder }), ...demoItems() });
const demoNotice = { _id: "sample-notice", title: "Portfolio review deadline", source: example.id, createdAt: received };
export async function demoRequest(path, { method = "GET", body } = {}) {
  const url = new URL(path, apiOrigin);
  const params = url.searchParams;
  if (url.pathname.startsWith("/api/jobs/demo-chat-")) {
    const job = demoChatJobs.get(url.pathname.split("/").at(-1));
    if (!job) throw Object.assign(new Error("Question expired."), { status: 404 });
    return Date.now() < job.ready ? { state: "active" } : { state: "completed", result: job.result };
  }
  if (url.pathname === "/api/reminders" || url.pathname.startsWith("/api/reminders/")) {
    if (method !== "GET") {
      const items = demoItems();
      const [, , , existingId, action] = url.pathname.split("/");
      const id = existingId || crypto.randomUUID();
      const previous = sampleReminders().find(item => item._id === id);
      if (action === "calendar") body = { calendarId: "sample-event" };
      const item = { kind: "reminder", status: "PENDING", ...previous, ...body, _id: id };
      items[id] = item;
      sessionStorage.setItem("mailpilot-demo-reminders", JSON.stringify(items));
      return action === "calendar" ? { id: item.calendarId } : item;
    }
    const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    const deadline = item => item.dueAt || item.dateOnly || "";
    const group = params.get("group");
    const sort = params.get("sort");
    const now = new Date().toISOString();
    return sampleReminders().filter(item => {
      if (["status", "type", "priority"].some(key => params.get(key) && item[key] !== params.get(key))) return false;
      const due = deadline(item);
      const active = ["PENDING", "SNOOZED"].includes(item.status);
      if (group === "review" && !item.needsReview) return false;
      if (["upcoming", "overdue"].includes(group)) {
        if (!active || item.needsReview || !due) return false;
        const overdue = due < (item.dueAt ? now : now.slice(0, 10));
        if (overdue !== (group === "overdue")) return false;
      }
      return ["from", "until"].every((key) => !params.get(key) || (due && (key === "from" ? due.slice(0, 10) >= params.get(key) : due.slice(0, 10) <= params.get(key))));
    }).sort((a, b) => Number(!deadline(a)) - Number(!deadline(b)) ||
      (sort === "priority" ? (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3) : 0) ||
      (sort === "nearest" ? 1 : -1) * deadline(a).localeCompare(deadline(b)));
  }
  if (url.pathname.startsWith("/api/jobs/portfolio-reply-")) {
    return Date.now() - Number(url.pathname.split("-").at(-1)) < 900
      ? { state: "active" }
      : { state: "completed", result: { text: "Hi Nina, thanks for the details. I’ll send my portfolio by Friday." } };
  }
  if (url.pathname === "/api/drafts" || url.pathname.startsWith("/api/drafts/")) {
    const drafts = loadDrafts();
    const id = url.pathname.split("/")[3];
    if (method === "GET") return id ? { id, message: drafts[id] } : {
      drafts: Object.entries(drafts).map(([id, message]) => ({ id, subject: message.subject, to: message.headers.to.join(", "), snippet: message.body.slice(0, 100), received: message.received || received })),
    };
    if (method === "DELETE") {
      delete drafts[id];
      saveDrafts(drafts);
      return null;
    }
    const nextId = id || crypto.randomUUID();
    const original = drafts[nextId];
    const attachments = [
      ...(body.keepFiles || []).map(index => original?.attachments[index]).filter(Boolean),
      ...(body.files || []).map(file => ({ name: file.name, size: Math.floor(file.base64.length * 3 / 4) })),
    ].map((file, index) => ({ ...file, index }));
    drafts[nextId] = {
      subject: body.subject, body: body.text, attachments, received: new Date().toISOString(),
      headers: { to: body.mode.startsWith("reply") ? example.headers.from : body.to, cc: body.cc, bcc: body.bcc },
    };
    saveDrafts(drafts);
    return { id: nextId };
  }
  if (url.pathname.startsWith("/api/jobs/portfolio-analysis-")) {
    if (Date.now() - demoJobStarted < 1300) return { state: "active" };
    sessionStorage.setItem("mailpilot-demo-analyzed", "true");
    return { state: "completed" };
  }
  switch (url.pathname) {
    case "/api/me": return { email: "Demo mailbox", connected: true, calendar: true, timezone: sessionStorage.getItem("mailpilot-demo-timezone") || "Asia/Kolkata" };
    case "/api/status": return { cached: 1, historyComplete: true, lastSync: received, stages: [{ _id: done() ? "done" : "pending", count: 1 }] };
    case "/api/settings":
      sessionStorage.setItem("mailpilot-demo-timezone", body.timezone);
      return null;
    case "/api/ai/health": return { provider: "gemini", model: "Sample responses", available: true, worker: true };
    case "/api/mailbox/gemini-chat":
    case "/api/mailbox/questions":
    case "/api/mailbox/weekly-chat": {
      const jobId = "demo-chat-" + crypto.randomUUID();
      const question = body.question.toLowerCase();
      const context = (body.earlierQuestions || []).join(" ");
      const overview = /\b(today|all mails?|key information|summary|summari[sz]e)\b/.test(question);
      const relevant = overview || /\b(portfolio|deadline|due|nina|projects?|friday)\b/.test(question) ||
        (/\b(it|that|them|which)\b/.test(question) && /portfolio|projects?/i.test(context));
      const projects = /\b(projects?|include|requirements?)\b/.test(question);
      const claim = projects ? insight.sourceQuote : quote;
      const answer = projects ? "Include links to two projects and briefly describe your role in each."
        : overview ? "Nina asks you to submit your portfolio by Friday at 5 PM. Include links to two projects and explain your role in each."
        : "Your portfolio is due Friday at 5 PM.";
      const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short" }).format(new Date());
      const direct = /\b(how many|count)\b/.test(question) ? "count"
        : /^(did i (?:receive|get)|is there)\b/.test(question) ? "existence"
        : /\b(list|latest|newest)\b/.test(question) ? "list" : "";
      const matches = !/\byesterday(?:['’]?s)?\b/.test(question) &&
        (!/\bunread\b/.test(question) || sampleLabels().includes("UNREAD")) &&
        (!/\bfrom\b/.test(question) || /\bnina\b|\b(?:today|inbox)\b/.test(question));
      demoChatJobs.set(jobId, {
        ready: Date.now() + 600,
        result: {
          version: 4, coverage: "index",
          scope: { mode: direct || "full-context", from: day, through: day, timezone: "Asia/Kolkata", matched: 1, readable: 1, reviewed: 1, sources: !direct && relevant ? 1 : 0 },
          ...(direct && { direct: { total: matches ? 1 : 0, keywordMatch: false, items: matches ? [example] : [] } }),
          paragraphs: !direct && relevant && matches ? [{ text: answer, sources: [{ quote: claim, id: example.id, subject: example.subject, received }] }] : [],
        },
      });
      return { jobId, version: 4 };
    }
    case "/api/analytics": return done() ? [{ _id: { category: sessionStorage.getItem("mailpilot-demo-category") || "WORK", priority: "HIGH", stage: "done" }, count: 1 }] : [];
    case "/api/insights": return done() ? [insight] : [];
    case "/api/followups": return done() && !sampleLabels().includes("TRASH") ? [example] : [];
    case "/api/notifications": return [{ ...demoNotice, read: sessionStorage.getItem("mailpilot-demo-notice-read") === "1" }];
    case "/api/notifications/sample-notice":
      sessionStorage.setItem("mailpilot-demo-notice-read", "1");
      return null;
    case "/api/mail/portfolio/html": return { html: "<p>Hi,</p><p><strong>Please submit your portfolio by Friday at 5 PM.</strong></p><p>Include links to two projects and a short description of your role on each.</p><p>Thanks,<br>Nina</p>" };
    case "/api/labels": return [{ id: "sample-projects", name: "Projects", type: "user" }];
    case "/api/threads/portfolio-thread": return [example];
    case "/api/send": {
      if (!body.confirm) throw new Error("Send confirmation is required.");
      if (body.draftId) {
        const drafts = loadDrafts();
        delete drafts[body.draftId];
        saveDrafts(drafts);
      }
      return { id: "sample-sent" };
    }
    case "/api/mail/portfolio/action": {
      const labels = new Set(sampleLabels());
      const remove = { archive: "INBOX", read: "UNREAD", unstar: "STARRED", removeLabel: body.label };
      const add = { unread: "UNREAD", star: "STARRED", addLabel: body.label };
      if (body.action === "trash") {
        labels.delete("INBOX");
        labels.add("TRASH");
      } else if (body.action === "restore") {
        labels.delete("TRASH");
        labels.add("INBOX");
      } else if (remove[body.action]) labels.delete(remove[body.action]);
      else if (add[body.action]) labels.add(add[body.action]);
      sessionStorage.setItem("mailpilot-demo-labels", JSON.stringify([...labels]));
      return { labelIds: [...labels] };
    }
    case "/api/mail": {
      const query = (url.searchParams.get("q") || "").toLowerCase();
      const labels = sampleLabels();
      const folder = url.searchParams.get("folder") || "INBOX";
      const label = url.searchParams.get("label");
      const matchesFolder = folder === "ALL" ? !labels.includes("TRASH") : folder === "ARCHIVE"
        ? !labels.includes("INBOX") && !labels.includes("TRASH") : labels.includes(folder);
      const matches = matchesFolder && (!label || labels.includes(label)) && (url.searchParams.get("unread") !== "true" || labels.includes("UNREAD")) &&
        [example.subject, example.from, example.body].some(value => value.toLowerCase().includes(query));
      return { rows: matches ? [{ ...example, labels }] : [], next: null };
    }
    case "/api/mail/portfolio": return {
      ...example, labels: sampleLabels(), stage: done() ? "done" : "pending",
      analysis: done() ? { summary: "Nina asks for a portfolio with two projects by Friday at 5 PM.", category: sessionStorage.getItem("mailpilot-demo-category") || "WORK", priority: "HIGH", actionRequired: true, replyRequired: true } : null,
      items: [...sampleReminders().filter(item => item.source === example.id), ...(done() ? [insight] : [])],
    };
    case "/api/mail/portfolio/category":
      sessionStorage.setItem("mailpilot-demo-category", body.category);
      return null;
    case "/api/ai/analyze":
      demoJobStarted = Date.now();
      return { jobId: "portfolio-analysis-" + demoJobStarted };
    case "/api/ai/reply": return { jobId: "portfolio-reply-" + Date.now() };
    default: throw new Error("This message is unavailable.");
  }
}
