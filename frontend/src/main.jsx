import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useParams, useSearchParams } from "react-router";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { io } from "socket.io-client";
import { apiOrigin, demoRequest, request, usesMailboxProxy } from "./api";
import { Composer, Drafts, GeminiReply, MessageActions } from "./mail-tools";
import { FollowUps, Notifications, Settings } from "./productivity";
import { MailboxPanel, mailboxTabs } from "./mailbox-panel";
import { MailTimestamp } from "./mail-timestamp";
import { PaneDivider, usePaneSizing } from "./pane-sizing";
import "./styles.css";

const demo = new URLSearchParams(location.search).get("demo") === "1";
const api = demo ? demoRequest : request;
function href(path, panel) {
  const query = new URLSearchParams({ ...(demo && { demo: "1" }), ...(panel && { panel }) });
  return query.size ? path + "?" + query : path;
}
const mailHref = (id, panel) => href("/inbox/" + encodeURIComponent(id), panel);
function checkSession(error) {
  if (error.status === 401) queryClient.invalidateQueries({ queryKey: ["session"] });
}
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query.queryKey[0] !== "session") checkSession(error);
    },
  }),
  mutationCache: new MutationCache({ onError: checkSession }),
});
const useFilters = create((set) => ({
  folder: "INBOX", search: "",
  setFolder: (folder) => set({ folder }),
  setSearch: (search) => set({ search }),
}));
const useAnalysisJobs = create((set) => ({
  jobs: {},
  saveJob: (id, jobId) => set(({ jobs }) => ({ jobs: { ...jobs, [id]: jobId } })),
}));
const sender = (value) => value?.split("<")[0].trim().replace(/^"|"$/g, "") || "Unknown sender";

function ErrorText({ error }) {
  return error && <p className="error" role="alert">{error.message === "Failed to fetch" ? "Cannot reach MailPilot. Check that the backend is running on localhost:4000." : error.message}</p>;
}

function App() {
  const session = useQuery({ queryKey: ["session"], queryFn: () => api("/api/me") });
  const { pathname } = useLocation();
  if (session.isPending) return <main className="welcome"><p>Opening MailPilot…</p></main>;
  if (session.error) {
    if (!["/login", "/signup"].includes(pathname)) return <Navigate to="/login" replace />;
    return <AuthScreen signup={pathname === "/signup"} sessionError={session.error} />;
  }
  return <Workspace account={session.data} />;
}

const authErrors = new Map([
  ["expired", "Your Google sign-in session expired. Continue with Google to try again."],
  ["cancelled", "Google sign-in was cancelled. You can try again when you’re ready."],
  ["consent", "Choose a verified Google account and grant Gmail access to continue."],
  ["failed", "Google sign-in could not be completed. Please try again."],
]);

function AuthScreen({ signup, sessionError }) {
  const { search } = useLocation();
  const callbackError = authErrors.get(new URLSearchParams(search).get("authError"));
  const screen = signup ? "signup" : "login";
  return <main className="welcome">
    <section className="welcome-card">
      <Brand />
      <h1>{signup ? "Create your MailPilot account" : "Sign in to MailPilot"}</h1>
      <p>{signup
        ? "Use the Google account whose Gmail inbox you want to connect. MailPilot creates your account after you grant Gmail access."
        : "Continue with the Google account connected to your Gmail inbox."}</p>
      {callbackError && <ErrorText error={new Error(callbackError)} />}
      {sessionError.status !== 401 && <ErrorText error={sessionError} />}
      <a className="primary auth-google" href={apiOrigin + "/auth/google?screen=" + screen}>Continue with Google</a>
      <p className="auth-switch">{signup ? "Already have an account?" : "New to MailPilot?"}{" "}
        <Link to={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Create an account"}</Link>
      </p>
      <Link className="auth-demo" to="/inbox?demo=1" reloadDocument>Try sample inbox</Link>
      {import.meta.env.VITE_PRIVACY_POLICY_URL?.trim() && <>
        <p>MailPilot helps you manage Gmail, find deadlines, and ask questions about your recent messages.</p>
        <p><a href="/privacy">Privacy Policy</a>{" · "}<a href="/terms">Terms of Service</a></p>
      </>}
    </section>
  </main>;
}

function Brand() {
  return <div className="brand"><span className="logo" aria-hidden="true">✦</span> MailPilot</div>;
}

function Workspace({ account }) {
  const client = useQueryClient();
  const panes = usePaneSizing();
  const [composer, openComposer] = useState(null);
  const [mailNotice, setMailNotice] = useState("");
  const open = entry => { setMailNotice(""); openComposer(entry); };
  const status = useQuery({ queryKey: ["status"], queryFn: () => api("/api/status"), refetchInterval: demo ? false : 15000 });
  const notifications = useQuery({
    queryKey: ["notifications"], queryFn: ({ signal }) => api("/api/notifications", { signal }), refetchInterval: demo ? false : 60000,
  });
  const sync = useMutation({ mutationFn: () => api("/api/sync", { method: "POST" }) });
  const logout = useMutation({
    mutationFn: () => api("/auth/logout", { method: "POST" }),
    onSuccess: () => { location.replace("/login"); },
  });
  useEffect(() => {
    if (demo) return;
    const socket = io(apiOrigin, {
      withCredentials: true,
      ...(usesMailboxProxy && { transports: ["polling"] }),
    });
    const invalidate = (...keys) => keys.forEach(key => client.invalidateQueries({ queryKey: [key] }));
    let mounted = true;
    socket.on("connect", () => invalidate("status", "mailbox", "mail", "reminders", "insights", "followups", "notifications"));
    socket.on("sync.progress", () => invalidate("status", "mailbox"));
    socket.on("sync.complete", () => invalidate("status", "mailbox", "mail"));
    socket.on("mail.analyzed", () => invalidate("status", "mailbox", "mail", "reminders", "insights", "followups", "analytics"));
    socket.on("notification", () => invalidate("notifications", "reminders"));
    socket.on("disconnect", reason => {
      if (reason === "io server disconnect") api("/api/me")
        .then(() => { if (mounted) socket.connect(); })
        .catch(checkSession);
    });
    return () => { mounted = false; socket.disconnect(); };
  }, [client]);
  const analyzed = status.data?.stages?.find(stage => stage._id === "done")?.count ?? 0;
  const unreadNotices = notifications.data?.filter(notice => !notice.read).length ?? 0;
  const screens = { api, mailHref, href, ErrorText };
  return <div className="workspace" style={panes.style}>
    <aside className="sidebar" id="navigation-pane">
      <Brand />
      <button className="primary" onClick={() => open({})}>Compose</button>
      <nav aria-label="Workspace">
        <NavLink to={href("/inbox")}>Inbox</NavLink>
        <NavLink to={href("/drafts")}>Drafts</NavLink>
        <NavLink to={href("/follow-ups")}>Follow-ups</NavLink>
        <NavLink to={href("/notifications")}>Notifications {unreadNotices > 0 && <span className="nav-count" aria-label={unreadNotices + " unread"}>{unreadNotices}</span>}</NavLink>
        <NavLink to={href("/settings")}>Settings</NavLink>
      </nav>
      <div className="account">
        <strong>{account.email}</strong>
        {status.data && <p>{status.data.cached} synced · {analyzed} analyzed</p>}
        <ErrorText error={status.error || sync.error || logout.error} />
        {demo ? <Link to="/" reloadDocument>Exit demo</Link> : <>
          <button onClick={() => sync.mutate()} disabled={sync.isPending}>Sync now</button>
          {sync.isSuccess && <small role="status">Sync queued</small>}
          <button onClick={() => logout.mutate()} disabled={logout.isPending}>Sign out</button>
        </>}
      </div>
    </aside>
    <PaneDivider {...panes.handle("sidebar")} />
    <div className="workspace-content">
    {mailNotice && <p className="mail-notice" role="status">{demo ? "Sample: " : ""}{mailNotice}</p>}
    <Routes>
      <Route path="/inbox/:id?" element={<Inbox open={open} panes={panes} account={account} />} />
      <Route path="/drafts" element={<Drafts api={api} open={open} ErrorText={ErrorText} />} />
      <Route path="/reminders" element={<Navigate to={href("/inbox", "reminders")} replace />} />
      <Route path="/key-points" element={<Navigate to={href("/inbox", "key-points")} replace />} />
      <Route path="/follow-ups" element={<FollowUps {...screens} />} />
      <Route path="/notifications" element={<Notifications {...screens} query={notifications} />} />
      <Route path="/settings" element={<Settings {...screens} account={account} status={status} demo={demo} />} />
      <Route path="*" element={<Navigate to={href("/inbox")} replace />} />
    </Routes>
    </div>
    {composer && <Composer entry={composer} api={api} ErrorText={ErrorText} close={notice => { openComposer(null); if (typeof notice === "string") setMailNotice(notice); }} />}
  </div>;
}

function Inbox({ open, panes, account }) {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("panel");
  const tab = Object.hasOwn(mailboxTabs, requestedTab) ? requestedTab : "key-points";
  const sourceHref = id => mailHref(id, tab);
  const backTo = href("/inbox", tab);
  const { folder, search, setFolder, setSearch } = useFilters();
  const [searchInput, setSearchInput] = useState(search);
  const [label, setLabel] = useState("");
  const [unread, setUnread] = useState(false);
  const labels = useQuery({ queryKey: ["labels"], queryFn: () => api("/api/labels") });
  const mailbox = useInfiniteQuery({
    queryKey: ["mailbox", folder, search, label, unread],
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ folder, limit: "30" });
      if (search) params.set("q", search);
      if (label) params.set("label", label);
      if (unread) params.set("unread", "true");
      if (pageParam) params.set("cursor", pageParam);
      return api("/api/mail?" + params, { signal });
    },
    getNextPageParam: (page) => page.next ?? undefined,
  });
  const rows = mailbox.data?.pages.flatMap(page => page.rows) ?? [];
  return <main className={`inbox ${id ? "has-selection" : ""}`}>
    <section className="message-list" id="message-list-pane" aria-label="Messages">
      <header className="list-header">
        <div className="list-title"><h1>Mail</h1><select aria-label="Folder" value={folder} onChange={e => setFolder(e.target.value)}>
          {Object.entries({ INBOX: "Inbox", ALL: "All mail", SENT: "Sent", STARRED: "Starred", IMPORTANT: "Important", ARCHIVE: "Archive", SPAM: "Spam", TRASH: "Trash" }).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select></div>
        <a className="mailbox-jump list-mailbox-jump" href="#smart-mail-pane">Mailbox tools ↓</a>
        <div className="mail-filters">
          <label><input type="checkbox" checked={unread} onChange={event => setUnread(event.target.checked)} /> Unread only</label>
          {!!labels.data?.some(item => item.type === "user") && <select aria-label="Filter by label" value={label} onChange={event => setLabel(event.target.value)}>
            <option value="">All labels</option>
            {labels.data.filter(item => item.type === "user").map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>}
        </div>
        <form role="search" onSubmit={e => { e.preventDefault(); setSearch(searchInput.trim()); }}>
          <input aria-label="Search mail" placeholder="Search mail" maxLength={200} value={searchInput} onChange={e => setSearchInput(e.target.value)} />
          <button className="secondary" type="submit">Search</button>
          {search && <button className="secondary" type="button" onClick={() => { setSearchInput(""); setSearch(""); }}>Clear</button>}
        </form>
      </header>
      {mailbox.isPending && <p className="list-message" role="status">Loading messages…</p>}
      <ErrorText error={mailbox.error} />
      {mailbox.isSuccess && rows.length === 0 && <p className="list-message">{search ? "No matching messages." : "No messages yet. Mail will appear as Gmail syncs."}</p>}
      {rows.map(mail => <Link key={mail.id} to={sourceHref(mail.id)} className={`message-row ${id === mail.id ? "selected" : ""}`} aria-current={id === mail.id ? "page" : undefined}>
        <div className="row-top"><strong>{sender(mail.from)}</strong><MailTimestamp value={mail.received} /></div>
        <div className="subject">{mail.labels?.includes("UNREAD") && <span className="unread-dot" aria-label="Unread" />} {mail.labels?.includes("STARRED") && <span aria-label="Starred">★ </span>}{mail.subject || "(No subject)"}{!!mail.attachments?.length && <span aria-label="Has attachments"> 📎</span>}</div>
        <div className="snippet">{mail.snippet}</div>
      </Link>)}
      {mailbox.hasNextPage && <button className="secondary load-more" disabled={mailbox.isFetchingNextPage} onClick={() => mailbox.fetchNextPage()}>{mailbox.isFetchingNextPage ? "Loading…" : "Load more"}</button>}
    </section>
    <PaneDivider {...panes.handle("list")} />
    <div className="detail-layout">
      {id ? <MailDetail key={id} id={id} open={open} backTo={backTo} sourceHref={sourceHref} /> : <div className="empty-reader"><span aria-hidden="true">✉</span><h2>Choose an email</h2><p>Open a message to read it.</p></div>}
      <PaneDivider {...panes.handle("smart")} />
      <MailboxPanel tab={tab} select={next => setSearchParams(previous => {
        const params = new URLSearchParams(previous);
        params.set("panel", next);
        return params;
      }, { replace: true })} api={api} mailHref={sourceHref} href={href} account={account} ErrorText={ErrorText} demo={demo} />
    </div>
  </main>;
}

function MailDetail({ id, open, backTo, sourceHref }) {
  const reader = React.useRef(null);
  const [showHighlights, setShowHighlights] = useState(false);
  const mail = useQuery({ queryKey: ["mail", id], queryFn: ({ signal }) => api("/api/mail/" + encodeURIComponent(id), { signal }) });
  const ready = !!mail.data;
  useEffect(() => {
    if (ready && window.matchMedia?.("(max-width: 1150px)").matches) {
      reader.current?.scrollIntoView({ block: "start" });
    }
  }, [id, ready]);
  if (mail.isPending) return <p className="reader" role="status">Opening email…</p>;
  if (mail.error) return <section className="reader"><Link to={backTo}>Back to inbox</Link><ErrorText error={mail.error} /></section>;
  const message = mail.data;
  return <article ref={reader} className="reader">
      <Link className="back" to={backTo}>← Back to mail</Link>
      <a className="mailbox-jump" href="#smart-mail-pane">Mailbox tools ↓</a>
      <h1>{message.subject || "(No subject)"}</h1>
      <div className="mail-meta">
        <span className="avatar" aria-hidden="true">{sender(message.from)[0].toUpperCase()}</span>
        <div><strong>{sender(message.from)}</strong><p>{message.from}</p></div>
        <MailTimestamp value={message.received} />
      </div>
      {message.to && <p className="recipients">To {message.to}{message.cc ? " · CC " + message.cc : ""}</p>}
      <MessageActions mail={message} api={api} open={open} ErrorText={ErrorText} demo={demo} />
      {message.cached !== false && <div className="reader-ai-actions">
        <AnalyzeMail mail={message} onHighlightsChange={setShowHighlights} />
        <GeminiReply mail={message} api={api} open={open} ErrorText={ErrorText} demo={demo} />
      </div>}
      {showHighlights && <MailHighlights mail={message} />}
      <MessageBody message={message} />
      {message.thread && <ThreadHistory mail={message} sourceHref={sourceHref} />}
  </article>;
}

function MailHighlights({ mail }) {
  if (mail.stage !== "done" || !mail.body?.trim()) return null;
  const items = mail.items || [];
  const insights = items.filter(item => item.kind === "insight" && item.title && item.sourceQuote);
  const quotes = new Set(insights.map(item => item.sourceQuote));
  const actions = items.filter(item => item.kind === "reminder" && item.title && item.sourceQuote &&
    (item.dateText || !quotes.has(item.sourceQuote)));
  const highlights = [...insights, ...actions];

  return <section className="mail-highlights" aria-labelledby="mail-highlights-heading" aria-live="polite">
    <h2 id="mail-highlights-heading">Key highlights</h2>
    {highlights.length ? <ul>
      {highlights.map(item => <li key={item._id}>
        <span>{item.title}</span>
        {item.dateText && <strong className="highlight-deadline">{item.dateText}</strong>}
        <details className="source-evidence">
          <summary>Source quote</summary>
          <blockquote>{item.sourceQuote}</blockquote>
        </details>
      </li>)}
    </ul> : <p>No specific highlights were found in this email.</p>}
  </section>;
}

function MessageBody({ message }) {
  const [plain, setPlain] = useState(false);
  const [showImages, setShowImages] = useState(false);
  const path = "/api/mail/" + encodeURIComponent(message.id) + "/html";
  const formatted = useQuery({
    queryKey: ["mail", message.id, "html", false],
    enabled: !message.html,
    queryFn: ({ signal }) => api(path, { signal }),
  });
  const initialHtml = message.html || formatted.data?.html;
  const hasExternalImages = initialHtml?.includes('data-mail-image="blocked"');
  const withImages = useQuery({
    queryKey: ["mail", message.id, "html", true],
    enabled: !!hasExternalImages && showImages,
    queryFn: ({ signal }) => api(path + "?images=1", { signal }),
  });
  const html = (showImages && withImages.data?.html) || initialHtml;
  const text = formatted.data?.text?.trim() ? formatted.data.text : message.body;
  return <section className="message-content" aria-label="Message body">
    {html && text && <button className="secondary body-format-toggle" onClick={() => setPlain(value => !value)}>
      {plain ? "Show formatted email" : "Show plain text"}
    </button>}
    {html && !plain && hasExternalImages && <button className="secondary body-format-toggle" disabled={withImages.isFetching} onClick={() => setShowImages(value => !value)}>
      {withImages.isFetching ? "Loading images…" : showImages ? "Hide external images" : "Load external images"}
    </button>}
    {withImages.error && showImages && <ErrorText error={withImages.error} />}
    {formatted.error && <p className="format-status" role="status">
      Could not load the original email. <button className="secondary" onClick={() => formatted.refetch()}>Try again</button>
    </p>}
    {html && !plain
      ? <div className="formatted-mail" dangerouslySetInnerHTML={{ __html: html }} />
      : <div className="message-body">{text?.trim() ? <PlainMail text={text} />
        : formatted.fetchStatus === "fetching" ? "Loading original email…"
        : formatted.error ? null : message.snippet || "This message has no text body."}</div>}
  </section>;
}

function PlainMail({ text }) {
  const parts = text.split(/(?:<((?:https?:\/\/)[^<>\s]+)>|\[((?:https?:\/\/)[^\[\]\s]+)\]|(https?:\/\/[^\s<>\[\]]+))/gi);
  return parts.map((value, index) => {
    if (!value || index % 4 === 0) return value;
    try {
      const url = new URL(value);
      return <a key={index} href={url.href} title={value} target="_blank" rel="noopener noreferrer">
        {value.length > 80 ? url.hostname : value}
      </a>;
    } catch {
      return value;
    }
  });
}

function ThreadHistory({ mail, sourceHref }) {
  const [expanded, setExpanded] = useState(false);
  const thread = useQuery({
    queryKey: ["thread", mail.thread], enabled: expanded,
    queryFn: ({ signal }) => api("/api/threads/" + encodeURIComponent(mail.thread), { signal }),
  });
  const other = thread.data?.filter(message => message.id !== mail.id) ?? [];
  return <details className="thread-history" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Conversation history</summary>
    {thread.isPending && expanded && <p role="status">Loading conversation…</p>}
    <ErrorText error={thread.error} />
    {thread.data && !other.length && <p>No other messages in this conversation.</p>}
    {other.map(message => <article className="evidence" key={message.id}>
      <Link to={sourceHref(message.id)}>{message.subject || "(No subject)"}</Link>
      <p>{sender(message.from)} · <MailTimestamp value={message.received} /></p>
    </article>)}
  </details>;
}

function AnalyzeMail({ mail, onHighlightsChange }) {
  const client = useQueryClient();
  const jobId = useAnalysisJobs(state => state.jobs[mail.id]);
  const saveJob = useAnalysisJobs(state => state.saveJob);
  const submit = useMutation({
    mutationFn: () => api("/api/ai/analyze", { method: "POST", body: { id: mail.id, cloudConsent: "gemini" } }),
    onSuccess: ({ jobId }) => saveJob(mail.id, jobId),
  });
  const job = useQuery({
    queryKey: ["job", jobId], enabled: !!jobId,
    queryFn: ({ signal }) => api("/api/jobs/" + encodeURIComponent(jobId), { signal }),
    refetchInterval: ({ state }) => state.error || ["completed", "failed"].includes(state.data?.state) ? false : 1200,
  });
  const state = job.data?.state;
  const completedHere = state === "completed" && submit.data?.jobId === jobId;
  const busy = submit.isPending || (jobId && !job.error && !["completed", "failed"].includes(state));
  useEffect(() => {
    if (state !== "completed") return;
    for (const key of [["reminders"], ["status"], ["mailbox"], ["insights"], ["followups"], ["analytics"]]) {
      client.invalidateQueries({ queryKey: key });
    }
    let active = true;
    client.invalidateQueries({ queryKey: ["mail", mail.id] }).then(() => {
      const refreshed = client.getQueryState(["mail", mail.id]);
      if (active && completedHere && refreshed?.status === "success") onHighlightsChange(true);
    });
    return () => { active = false; };
  }, [client, mail.id, state, completedHere, onHighlightsChange]);
  return <section aria-label="Analyze email">
    <button className="primary" disabled={busy} aria-describedby={demo ? undefined : "analysis-data"} onClick={() => {
      onHighlightsChange(false);
      saveJob(mail.id, null);
      submit.mutate();
    }}>{mail.stage === "done" ? "Analyze again" : "Analyze with Gemini"}</button>
    {!demo && <p className="analysis-data" id="analysis-data">Sends this email’s details and body to Gemini.</p>}
    <p role="status" className="job-status">{busy ? (state === "active" ? "Analyzing email…" : "Analysis queued…") : completedHere ? "Analysis complete" : ""}</p>
    <ErrorText error={submit.error || (state === "failed" ? new Error(job.data.error || "Analysis failed.") : null)} />
    {job.error && <><ErrorText error={job.error} /><button className="secondary" onClick={() => job.refetch()}>Check job again</button></>}
    {mail.stage === "failed" && state !== "failed" && !busy && <p className="error" role="alert">{mail.reason || "The last analysis failed. You can retry this email."}</p>}
    {mail.stage === "done" && <details><summary>Edit AI category</summary><CategoryEditor mail={mail} /></details>}
  </section>;
}

function CategoryEditor({ mail }) {
  const client = useQueryClient();
  const [category, setCategory] = useState(null);
  const current = mail.analysis?.category;
  const mutation = useMutation({
    mutationFn: () => api("/api/mail/" + encodeURIComponent(mail.id) + "/category", { method: "PATCH", body: { category } }),
    onSuccess: () => {
      setCategory(null);
      for (const key of [["mail", mail.id], ["mailbox"], ["analytics"]]) client.invalidateQueries({ queryKey: key });
    },
  });
  return <form className="product-fields" onSubmit={event => { event.preventDefault(); mutation.mutate(); }}>
    <label>AI category<input maxLength={40} value={category ?? current ?? ""} onChange={event => setCategory(event.target.value)} /></label>
    <button className="secondary" disabled={mutation.isPending || !category?.trim() || category === current}>Save category</button>
    <ErrorText error={mutation.error} />
  </form>;
}

createRoot(document.getElementById("root")).render(
  <QueryClientProvider client={queryClient}><BrowserRouter><App /></BrowserRouter></QueryClientProvider>,
);
