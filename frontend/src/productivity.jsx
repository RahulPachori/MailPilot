import React, { useState } from "react";
import { Link, useLocation } from "react-router";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiOrigin, refreshSession } from "./api";
import { MailTimestamp } from "./mail-timestamp";

const priorities = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
const statuses = { PENDING: "Pending", COMPLETED: "Completed", SNOOZED: "Snoozed", CANCELLED: "Dismissed", SUPERSEDED: "Superseded" };
const groups = { upcoming: "Upcoming", overdue: "Overdue", review: "Needs review" };
const sorts = { latest: "Latest deadline first", nearest: "Nearest deadline first", priority: "Priority first" };
const stamp = value => value ? new Date(value).toLocaleString() : "";
const deadlineDate = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const dateOnlyFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const deadlineTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const calendarDay = (value, zone) => {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return Date.parse(value);
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return NaN;
  const format = timeZone => new Intl.DateTimeFormat("en-CA", {
    timeZone, calendar: "iso8601", year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(date);
  let parts;
  try { parts = format(zone); } catch { parts = format(undefined); }
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(fields.year, fields.month - 1, fields.day);
};
const localValue = value => {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function Options({ values }) {
  return Object.entries(values).map(([key, label]) => <option key={key} value={key}>{label}</option>);
}

function Page({ title, children, embedded }) {
  if (embedded) return <div className="embedded-productivity">{children}</div>;
  return <main className="productivity"><h1>{title}</h1>{children}</main>;
}

function Results({ query, pending, empty, ErrorText, children }) {
  return <>
    {query.isPending && <p role="status">{pending}</p>}
    <ErrorText error={query.error} />
    {query.isSuccess && (query.data.length ? children : <p>{empty}</p>)}
  </>;
}

function LoadMore({ query }) {
  return query.hasNextPage && <button className="secondary" disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>{query.isFetchingNextPage ? "Loading…" : "Load more"}</button>;
}

function Deadline({ item }) {
  const timed = item.endAt || item.dueAt;
  const day = item.endDateOnly || item.dateOnly;
  const date = new Date(timed || day || NaN);
  const active = ["PENDING", "SNOOZED"].includes(item.status);
  const localToday = localValue(Date.now()).slice(0, 10);
  const overdue = active && (timed ? date < Date.now() : day && day < localToday);
  if (item.needsReview || !Number.isFinite(date.getTime())) {
    return <div className="reminder-deadline deadline-neutral">
      <strong>{item.dateText ? "Deadline needs review" : "No deadline stated"}</strong>
      {item.dateText && <span>{item.dateText}</span>}
    </div>;
  }
  return <div className={`reminder-deadline ${overdue ? "deadline-overdue" : ""}`}>
    <span className="deadline-label">{overdue ? "Overdue" : "Due by"}</span>
    <time dateTime={timed || day}>
      <strong>{(timed ? deadlineDate : dateOnlyFormat).format(date)}</strong>
      <span>{timed ? deadlineTime.format(date) : "Time unspecified"}</span>
    </time>
    {(item.endAt || item.endDateOnly) && <span>From {item.endAt ? stamp(item.dueAt) : item.dateOnly}</span>}
  </div>;
}

function ReminderBasis({ item }) {
  if (item.kind !== "reminder" || !item.source) return null;
  const due = item.endAt || item.endDateOnly || item.dueAt || item.dateOnly;
  const days = (calendarDay(due, item.timezone) - calendarDay(item.sourceReceived, item.timezone)) / 86400000;
  return <div className="reminder-basis">
    {item.sourceReceived && <span>Email received <MailTimestamp value={item.sourceReceived} /></span>}
    {!item.needsReview && Number.isFinite(days) && <span>
      {days === 0 ? "0 days · due on receipt date" : `${Math.abs(days)} calendar ${Math.abs(days) === 1 ? "day" : "days"} ${days < 0 ? "before" : "after"} receipt`}
    </span>}
    {item.dateText && <span>Deadline wording: “{item.dateText}”</span>}
  </div>;
}

function cardTitle(item) {
  const title = item.title?.trim() || "";
  const vague = /^(?:(?:important |key |event |contest )?(?:update|information|announcement|details|deadline)|registration|prizes?|prize details|action required|register(?: now| for (?:the )?(?:event|contest))?|submit|apply|reply|follow up)[.!]?$/i.test(title);
  if (vague && item.kind === "insight" && item.sourceQuote) {
    const quote = item.sourceQuote.replace(/\s+/g, " ").trim();
    return quote.length > 150 ? quote.slice(0, 150).replace(/\s+\S*$/, "") + "…" : quote;
  }
  return vague && item.sourceSubject && item.sourceSubject !== title ? title + " · " + item.sourceSubject : title || item.sourceSubject || "Untitled";
}

function SourceMail({ item, sourceHref }) {
  if (!item.source) return null;
  const sender = item.sender?.match(/<([^<>]+)>/)?.[1] || item.sender;
  return <div className="evidence-source">
    {item.sourceSubject && <span><strong>Mail subject</strong> {item.sourceSubject}</span>}
    {sender && <span><strong>From</strong> {sender}</span>}
    <span><strong>Mail ID</strong> <code>{item.source}</code></span>
    {sourceHref && <Link to={sourceHref(item.source)}>Go to mail</Link>}
  </div>;
}

export function Evidence({ item, sourceHref, children }) {
  const reminder = item.kind === "reminder";
  return <article className={`evidence ${reminder ? "reminder-card" : ""}`}>
    <div className={reminder ? "reminder-content" : undefined}>
      <strong>{cardTitle(item)}</strong>
      {reminder && <div className="tags">
        {item.status && <span>{statuses[item.status] || item.status}</span>}
        {item.priority && <span>{priorities[item.priority] || item.priority} priority</span>}
      </div>}
      {reminder && item.notifyAt && item.notifyAt !== item.dueAt && <p className="reminder-alert">Alert <MailTimestamp value={item.notifyAt} /></p>}
    </div>
    {reminder && <Deadline item={item} />}
    <div className={reminder ? "reminder-details" : undefined}>
    <ReminderBasis item={item} />
    {item.sourceQuote && (reminder ? <details className="source-evidence">
      <summary>Source quote</summary><blockquote>{item.sourceQuote}</blockquote>
    </details> : <blockquote>{item.sourceQuote}</blockquote>)}
    {item.description && item.description !== item.sourceQuote && <p>{item.description}</p>}
    <SourceMail item={item} sourceHref={sourceHref} />
    {children}
    </div>
  </article>;
}

function ReminderForm({ item, save, close, busy, error, ErrorText }) {
  const [title, setTitle] = useState(item?.title || "");
  const [description, setDescription] = useState(item?.description === item?.sourceQuote ? "" : item?.description || "");
  const [priority, setPriority] = useState(item?.priority || "MEDIUM");
  const [type, setType] = useState(item?.type || "TASK");
  const [dateKind, setDateKind] = useState(item?.dueAt ? "time" : item?.dateOnly ? "date" : "");
  const [datetime, setDatetime] = useState(localValue(item?.dueAt));
  const [day, setDay] = useState(item?.dateOnly || "");
  const [notify, setNotify] = useState(localValue(item?.notifyAt));
  const [dueChanged, setDueChanged] = useState(false);
  const [alertChanged, setAlertChanged] = useState(false);
  const submit = event => {
    event.preventDefault();
    if (!title.trim()) return;
    const body = { title: title.trim(), description: description.trim(), priority, type: type.trim() || "TASK" };
    if (!item || dueChanged) {
      body.dueAt = dateKind === "time" ? new Date(datetime).toISOString() : null;
      body.dateOnly = dateKind === "date" ? day : null;
      body.needsReview = false;
    }
    if (!item || alertChanged) body.notifyAt = notify ? new Date(notify).toISOString() : null;
    else if (dueChanged && item.notifyAt && Date.parse(item.notifyAt) === Date.parse(item.dueAt)) {
      body.notifyAt = body.dueAt && Date.parse(body.dueAt) > Date.now() ? body.dueAt : null;
    }
    save(body);
  };
  return <form className="product-form evidence" onSubmit={submit}>
    <h2>{item ? "Edit reminder" : "New reminder"}</h2>
    <label>Title<input required maxLength={240} value={title} onChange={e => setTitle(e.target.value)} /></label>
    <label>Notes<textarea rows={2} maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} /></label>
    <div className="product-fields">
      <label>Priority<select value={priority} onChange={e => setPriority(e.target.value)}><Options values={priorities} /></select></label>
      <label>Type<input maxLength={80} value={type} onChange={e => setType(e.target.value)} /></label>
      <label>Deadline<select value={dateKind} onChange={e => { setDateKind(e.target.value); setDueChanged(true); }}>
        <option value="">No deadline</option><option value="date">Date only</option><option value="time">Date and time</option>
      </select></label>
      {dateKind === "time" && <label>Due date and time (local)<input type="datetime-local" required value={datetime} onChange={e => { setDatetime(e.target.value); setDueChanged(true); }} /></label>}
      {dateKind === "date" && <label>Due date<input type="date" required value={day} onChange={e => { setDay(e.target.value); setDueChanged(true); }} /></label>}
      <label>Alert time (local)<input type="datetime-local" value={notify} onChange={e => { setNotify(e.target.value); setAlertChanged(true); }} /></label>
    </div>
    {item?.needsReview && item.dateText && <p>Original date text: {item.dateText}</p>}
    <ErrorText error={error} />
    <div className="mail-actions"><button className="primary" disabled={busy}>Save reminder</button><button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button></div>
  </form>;
}

function ReminderRow({ item, api, mailHref, href, account, ErrorText }) {
  const client = useQueryClient();
  const [form, setForm] = useState("");
  const [snooze, setSnooze] = useState("");
  const [calendarEnd, setCalendarEnd] = useState("");
  const path = "/api/reminders/" + encodeURIComponent(item._id);
  const mutation = useMutation({
    mutationFn: ({ calendar, body }) => api(path + (calendar ? "/calendar" : ""), { method: calendar ? "POST" : "PATCH", body }),
    onSuccess: () => {
      setForm("");
      client.invalidateQueries({ queryKey: ["reminders"] });
      if (item.source) client.invalidateQueries({ queryKey: ["mail", item.source] });
    },
  });
  const adjust = body => mutation.mutate({ body });
  const choose = next => { mutation.reset(); setForm(next); };
  const active = ["PENDING", "SNOOZED"].includes(item.status);
  const calendarEligible = item.dueAt && !item.needsReview && !["CANCELLED", "SUPERSEDED"].includes(item.status);
  return <div>
    <Evidence item={item} sourceHref={mailHref}>
      <div className="mail-actions">
        <button className="secondary" disabled={mutation.isPending} onClick={() => choose("edit")}>Edit</button>
        {active ? <>
          <button className="secondary" disabled={mutation.isPending} onClick={() => adjust({ status: "COMPLETED" })}>Complete</button>
          <button className="secondary" disabled={mutation.isPending} onClick={() => { setSnooze(localValue(Date.now() + 3600000)); choose("snooze"); }}>Snooze</button>
          <button className="secondary" disabled={mutation.isPending} onClick={() => adjust({ status: "CANCELLED" })}>Dismiss</button>
        </> : item.status !== "SUPERSEDED" && <button className="secondary" disabled={mutation.isPending} onClick={() => adjust({ status: "PENDING", notifyAt: null })}>Reopen</button>}
        {item.calendarId ? <span>Added to Calendar</span> : calendarEligible && (account.calendar
          ? <button className="secondary" disabled={mutation.isPending} onClick={() => { setCalendarEnd(localValue(Date.parse(item.dueAt) + 3600000)); choose("calendar"); }}>Add to Calendar</button>
          : <Link to={href("/settings")}>Connect Calendar</Link>)}
      </div>
      {form !== "edit" && <ErrorText error={mutation.error} />}
      {form === "snooze" && <form className="product-fields" onSubmit={event => {
        event.preventDefault();
        adjust({ status: "SNOOZED", notifyAt: new Date(snooze).toISOString() });
      }}>
        <label>Notify me at (local)<input type="datetime-local" required min={localValue(Date.now() + 60000)} value={snooze} onChange={e => setSnooze(e.target.value)} /></label>
        <button className="primary" disabled={mutation.isPending}>Set snooze</button>
        <button type="button" className="secondary" disabled={mutation.isPending} onClick={() => choose("")}>Cancel</button>
      </form>}
      {form === "calendar" && <form className="product-fields" onSubmit={event => {
        event.preventDefault();
        mutation.mutate({ calendar: true, body: { endAt: new Date(calendarEnd).toISOString() } });
      }}>
        <p>Starts {stamp(item.dueAt)}</p>
        <label>Ends (local)<input type="datetime-local" required min={localValue(Date.parse(item.dueAt) + 60000)} value={calendarEnd} onChange={e => setCalendarEnd(e.target.value)} /></label>
        <button className="primary" disabled={mutation.isPending}>Create event</button>
        <button type="button" className="secondary" disabled={mutation.isPending} onClick={() => choose("")}>Cancel</button>
      </form>}
    </Evidence>
    {form === "edit" && <ReminderForm item={item} save={adjust} close={() => choose("")} busy={mutation.isPending} error={mutation.error} ErrorText={ErrorText} />}
  </div>;
}

export function Reminders({ api, mailHref, href, account, ErrorText, embedded }) {
  const client = useQueryClient();
  const [filters, setFilters] = useState({ group: "", status: "", priority: "", type: "", from: "", until: "", sort: "latest" });
  const [create, setCreate] = useState(false);
  const update = (key, value) => setFilters(prev => ({ ...prev, [key]: value }));
  const query = useInfiniteQuery({
    queryKey: ["reminders", filters], initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ offset: pageParam });
      for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
      return api("/api/reminders?" + params, { signal });
    },
    getNextPageParam: (last, pages) => last.length === 100 ? pages.length * 100 : undefined,
  });
  const add = useMutation({
    mutationFn: body => api("/api/reminders", { method: "POST", body }),
    onSuccess: () => { setCreate(false); client.invalidateQueries({ queryKey: ["reminders"] }); },
  });
  const rows = query.data?.pages.flat() ?? [];
  const filtersFields = <div className="product-fields evidence">
    <label>View<select value={filters.group} onChange={e => update("group", e.target.value)}><option value="">All dates</option><Options values={groups} /></select></label>
    <label>Status<select value={filters.status} onChange={e => update("status", e.target.value)}><option value="">All statuses</option><Options values={statuses} /></select></label>
    <label>Priority<select value={filters.priority} onChange={e => update("priority", e.target.value)}><option value="">All priorities</option><Options values={priorities} /></select></label>
    <label>Type<input maxLength={80} value={filters.type} onChange={e => update("type", e.target.value)} /></label>
    <label>From<input type="date" value={filters.from} onChange={e => update("from", e.target.value)} /></label>
    <label>Through<input type="date" value={filters.until} onChange={e => update("until", e.target.value)} /></label>
    <label>Sort<select value={filters.sort} onChange={e => update("sort", e.target.value)}><Options values={sorts} /></select></label>
  </div>;
  return <Page title="Reminders" embedded={embedded}>
    <button className="primary" onClick={() => { add.reset(); setCreate(true); }}>New reminder</button>
    {create && <ReminderForm save={body => add.mutate(body)} close={() => setCreate(false)} busy={add.isPending} error={add.error} ErrorText={ErrorText} />}
    {embedded ? <details className="panel-filters"><summary>Filters and sort</summary>{filtersFields}</details> : filtersFields}
    {query.isPending && <p role="status">Loading reminders…</p>}
    <ErrorText error={query.error} />
    {query.isSuccess && !rows.length && <p>No reminders match this view.</p>}
    {rows.map(item => <ReminderRow key={item._id} item={item} api={api} mailHref={mailHref} href={href} account={account} ErrorText={ErrorText} />)}
    <LoadMore query={query} />
  </Page>;
}

export function KeyPoints({ api, mailHref, ErrorText, embedded }) {
  const query = useQuery({
    queryKey: ["insights", "key-points"],
    queryFn: ({ signal }) => api("/api/insights?view=key-points", { signal }),
  });
  return <Page title="Key points" embedded={embedded}>
    <Results query={query} pending="Loading key points…" empty="No priority updates yet. Analyze an email to check for key points." ErrorText={ErrorText}>
      <ul className="key-point-list">
        {query.data?.map(item => <li key={item._id}>
          <span>{cardTitle(item)}</span>
          <div className="key-point-source">
            <Link to={mailHref(item.source)}>{item.sourceSubject || "(No subject)"}</Link>
            <MailTimestamp value={item.sourceReceived} />
          </div>
        </li>)}
      </ul>
    </Results>
  </Page>;
}

export function FollowUps({ api, mailHref, ErrorText }) {
  const query = useQuery({ queryKey: ["followups"], queryFn: ({ signal }) => api("/api/followups", { signal }) });
  return <Page title="Follow-ups">
    <p>Messages flagged by AI as potentially needing a reply.</p>
    <Results query={query} pending="Loading follow-ups…" empty="No messages are flagged for follow-up." ErrorText={ErrorText}>
      {query.data?.map(mail => <article className="evidence" key={mail.id}>
        <Link to={mailHref(mail.id)}>{mail.subject || "(No subject)"}</Link>
        <p>{mail.from} · <MailTimestamp value={mail.received} /></p>
      </article>)}
    </Results>
  </Page>;
}

export function Notifications({ api, mailHref, query, ErrorText }) {
  const client = useQueryClient();
  const read = useMutation({
    mutationFn: id => api("/api/notifications/" + encodeURIComponent(id), { method: "PATCH" }),
    onSuccess: (_, id) => {
      client.setQueryData(["notifications"], rows => rows?.map(row => row._id === id ? { ...row, read: true } : row));
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
  return <Page title="Notifications">
    <ErrorText error={read.error} />
    <Results query={query} pending="Loading notifications…" empty="No notifications yet." ErrorText={ErrorText}>
      {query.data?.map(item => <article className="evidence" key={item._id}>
        <strong>{item.title}</strong>
        {item.createdAt && <p>{stamp(item.createdAt)}</p>}
        <div className="mail-actions">
          {item.source && <Link to={mailHref(item.source)}>Open source email →</Link>}
          {!item.read ? <button className="secondary" disabled={read.isPending} onClick={() => read.mutate(item._id)}>Mark as read</button> : <span>Read</span>}
        </div>
      </article>)}
    </Results>
  </Page>;
}

export function Settings({ api, account, status, demo, ErrorText }) {
  const client = useQueryClient();
  const { search } = useLocation();
  const calendarError = new URLSearchParams(search).get("authError");
  const [timezone, setTimezone] = useState(account.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone);
  const health = useQuery({ queryKey: ["ai-health"], queryFn: ({ signal }) => api("/api/ai/health", { signal }) });
  const analytics = useQuery({ queryKey: ["analytics"], queryFn: ({ signal }) => api("/api/analytics", { signal }) });
  const save = useMutation({
    mutationFn: () => api("/api/settings", { method: "PATCH", body: { timezone: timezone.trim() } }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ["session"] }); client.invalidateQueries({ queryKey: ["reminders"] }); },
  });
  const disconnect = useMutation({
    mutationFn: () => api("/api/disconnect", { method: "POST" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["session"] }),
  });
  const calendarConnect = useMutation({
    mutationFn: refreshSession,
    onSuccess: () => { window.location.assign(apiOrigin + "/auth/google?calendar=1&screen=settings"); },
  });
  const counts = Object.fromEntries((status.data?.stages || []).map(stage => [stage._id, stage.count]));
  const categories = new Map();
  for (const row of analytics.data || []) if (row._id?.category) {
    const category = row._id.category;
    categories.set(category, (categories.get(category) || 0) + row.count);
  }
  return <Page title="Settings">
    <section className="evidence">
      <h2>Google account</h2><p>{account.email}</p><p>Gmail {account.connected ? "connected" : "disconnected"}</p>
      {!demo && (account.connected
        ? <button className="secondary" disabled={disconnect.isPending} onClick={() => { if (window.confirm("Disconnect Gmail? Your cached mail and reminders will stay in MailPilot.")) disconnect.mutate(); }}>Disconnect Gmail</button>
        : <a className="secondary" href={apiOrigin + "/auth/google?screen=login"}>Reconnect Gmail</a>)}
      <ErrorText error={disconnect.error} />
      <h3>Google Calendar</h3>
      <p>{account.calendar ? "Connected" : "Connect Calendar to create events from reminders with a confirmed date and time."}</p>
      {calendarError && <p className="error" role="alert">{calendarError === "account" ? "Choose the same Google account you use for Gmail." : "Calendar access was not granted. You can try again."}</p>}
      {!account.calendar && !demo && <button className="secondary" disabled={calendarConnect.isPending || !account.connected} onClick={() => calendarConnect.mutate()}>Connect Calendar</button>}
      <ErrorText error={calendarConnect.error} />
    </section>
    <section className="evidence">
      <h2>Timezone</h2><p>MailPilot uses this timezone to interpret deadlines without an explicit timezone.</p>
      <form className="product-fields" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
        <label>Timezone<input required list="timezones" value={timezone} onChange={e => { save.reset(); setTimezone(e.target.value); }} /></label>
        <datalist id="timezones">{(Intl.supportedValuesOf?.("timeZone") || []).map(zone => <option value={zone} key={zone} />)}<option value="UTC" /></datalist>
        <button className="primary" disabled={save.isPending}>Save timezone</button>
      </form>
      {save.isSuccess && <p role="status">Timezone saved.</p>}
      <ErrorText error={save.error} />
    </section>
    <section className="evidence">
      <h2>Mailbox coverage</h2>
      {status.isPending && <p role="status">Loading sync status…</p>}
      <ErrorText error={status.error} />
      {status.data && <dl className="status-grid">
        <div><dt>Cached</dt><dd>{status.data.cached}</dd></div>
        {status.data.semanticIndexed !== undefined && <div><dt>Semantic index</dt><dd>{status.data.semanticIndexed}</dd></div>}
        <div><dt>Analyzed</dt><dd>{counts.done || 0}</dd></div>
        <div><dt>Failed</dt><dd>{counts.failed || 0}</dd></div>
        <div><dt>Last sync</dt><dd>{stamp(status.data.lastSync) || "Waiting for sync"}</dd></div>
      </dl>}
      {status.data?.error && <p className="error" role="alert">{status.data.error}</p>}
      {status.data && <p>{status.data.historyComplete ? "Seven-day mail sync complete." : account.connected ? "Syncing the seven-day mail cache." : "Connect Gmail to continue syncing."}</p>}
      {!!categories.size && <><h3>Analyzed categories</h3><ul>{[...categories].map(([category, count]) => <li key={category}>{category} · {count}</li>)}</ul></>}
      <ErrorText error={analytics.error} />
    </section>
    <section className="evidence">
      <h2>AI status</h2>
      {health.isPending && <p role="status">Checking model and worker…</p>}
      <ErrorText error={health.error} />
      {health.data && <>
        <p>{health.data.provider === "gemini" ? "Gemini · " + health.data.model : "Ollama"}</p>
        <p>Model {(health.data.available ?? health.data.generation) ? "available" : "unavailable"} · Worker {health.data.worker ? "ready" : "unavailable"}</p>
        {health.data.error && <p className="error" role="alert">{health.data.error}</p>}
      </>}
      <button className="secondary" disabled={health.isFetching} onClick={() => health.refetch()}>Check AI status</button>
    </section>
  </Page>;
}
