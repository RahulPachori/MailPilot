import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyPoints, Reminders } from "./productivity";

export const mailboxTabs = { "key-points": "Key points", reminders: "Reminders", chat: "Chat" };

export function MailboxPanel({ tab, select, ...props }) {
  const buttons = useRef([]);
  const panel = useRef(null);
  const tabs = Object.keys(mailboxTabs);
  function change(next, focus) {
    select(tabs[next]);
    if (panel.current) panel.current.scrollTop = 0;
    if (focus) buttons.current[next]?.focus();
  }
  return <aside ref={panel} className="smart-panel mailbox-panel" id="smart-mail-pane" aria-label="Mailbox tools">
    <div className="mailbox-tabs" role="tablist" aria-label="Mailbox tools">
      {tabs.map((key, index) => <button
        ref={element => { buttons.current[index] = element; }}
        key={key} id={"mailbox-tab-" + key} type="button" role="tab"
        aria-selected={tab === key} aria-controls={"mailbox-view-" + key} tabIndex={tab === key ? 0 : -1}
        onClick={() => change(index, false)}
        onKeyDown={event => {
          const targets = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 };
          if (!Object.hasOwn(targets, event.key)) return;
          event.preventDefault();
          change(targets[event.key], true);
        }}
      >{mailboxTabs[key]}</button>)}
    </div>
    {tabs.map(key => <section key={key} role="tabpanel" id={"mailbox-view-" + key}
      aria-labelledby={"mailbox-tab-" + key} hidden={tab !== key} className="mailbox-view">
      {key === "key-points" && tab === key && <KeyPoints {...props} embedded />}
      {key === "reminders" && tab === key && <Reminders {...props} embedded />}
      {key === "chat" && <MailboxChat {...props} />}
    </section>)}
  </aside>;
}

function MailboxChat({ api, mailHref, ErrorText, demo }) {
  const [draft, setDraft] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [conversationId, setConversationId] = useState(null);
  const [turns, setTurns] = useState([]);
  const [running, setRunning] = useState(null);
  const [failure, setFailure] = useState(null);
  const latest = useRef(null);
  const submit = useMutation({
    mutationFn: async payload => {
      try {
        const result = await api("/api/mailbox/gemini-chat", { method: "POST", body: payload });
        if (result?.version !== 4) throw new Error("Restart the MailPilot backend to use weekly mailbox chat.");
        return result;
      } catch (error) {
        if (error.status === 404) throw new Error("Restart the MailPilot backend to use weekly mailbox chat.");
        throw error;
      }
    },
    onSuccess: ({ jobId }, { question }) => {
      setDraft("");
      setRunning({ jobId, question });
    },
    onSettled: () => setConfirmation(""),
  });
  const jobId = running?.jobId;
  const job = useQuery({
    queryKey: ["job", jobId], enabled: !!jobId,
    queryFn: ({ signal }) => api("/api/jobs/" + encodeURIComponent(jobId), { signal }),
    refetchInterval: ({ state }) => state.error || ["completed", "failed"].includes(state.data?.state) ? false : 1200,
  });
  useEffect(() => {
    if (!running) return;
    if (job.data?.state === "completed") {
      const result = job.data.result;
      if (result?.version === 4 && result.scope) {
        setTurns(previous => [...previous, { ...running, ...result }].slice(-20));
      } else {
        setFailure(new Error("Restart the MailPilot backend to use weekly mailbox chat."));
        setDraft(running.question);
      }
      setRunning(null);
    }
    if (job.data?.state === "failed") {
      setFailure(new Error(job.data.error || "Mailbox chat could not answer this question."));
      setDraft(running.question);
      setRunning(null);
    }
  }, [job.data, running]);
  useEffect(() => {
    if (latest.current?.getClientRects().length) latest.current.scrollIntoView({ block: "nearest" });
  }, [running, turns]);

  const busy = submit.isPending || !!running;
  function send(question) {
    setFailure(null);
    const id = conversationId || crypto.randomUUID();
    setConversationId(id);
    submit.mutate({
      question,
      conversationId: id,
      earlierQuestions: turns.slice(-6).map(turn => turn.question),
      cloudConsent: "gemini",
    });
  }
  return <div className="mailbox-chat">
    <div className="chat-heading"><h2>Chat with your mail</h2>
      {!!turns.length && <button type="button" className="secondary" disabled={busy}
        onClick={() => { setTurns([]); setDraft(""); setConfirmation(""); setConversationId(null); setFailure(null); submit.reset(); }}>New chat</button>}
    </div>
    {turns.length === 0 && !running && <div className="chat-welcome">
      <p>Ask Gemini about mail from the past seven days. Answers link to the original messages.</p>
      <div className="chat-starters">{["Summarize today’s mail", "How many unread emails did I get yesterday?", "Which emails mention an upcoming deadline?"].map(question =>
        <button type="button" className="secondary" key={question} onClick={() => { setConfirmation(""); setDraft(question); document.getElementById("mailbox-question")?.focus(); }}>{question}</button>)}</div>
    </div>}
    <div className="chat-turns" aria-live="polite">
      {turns.map(turn => <article key={turn.jobId} className="chat-turn">
        <p className="chat-question">{turn.question}</p>
        <ChatCoverage turn={turn} />
        {turn.contextLimited && <p role="status">This week’s mail exceeded Gemini’s context limit. This answer uses excerpts from the local index.</p>}
        {turn.localOnly && !!turn.localClaims?.length && !demo && <p role="status">Showing findings from the local index. Gemini was unavailable for this answer.</p>}
        {turn.paragraphs?.length ? <div className="chat-answer">
          {turn.paragraphs.map((paragraph, index) => <div className="chat-claim" key={index}>
            <p className="chat-answer-text">{paragraph.text}</p>
            <ul className="chat-source-list" aria-label="Source emails">{paragraph.sources.map((source, index) => <li key={index}>
              <Link to={mailHref(source.id)}>{source.subject || "Open source email"}</Link>
              {source.received && <time className="chat-source-date" dateTime={source.received}>
                {receivedTime(source.received, turn.scope.timezone)}
              </time>}
              {source.quote && <details>
                <summary>Supporting quote</summary>
                <blockquote>{source.quote}</blockquote>
              </details>}
            </li>)}</ul>
          </div>)}
        </div> : turn.direct ? <DirectMailAnswer turn={turn} mailHref={mailHref} /> : turn.claims?.length ? <div className="chat-answer">
          {turn.claims.map((claim, index) => <div className="chat-claim" key={index}>
            <blockquote>{claim.quote}</blockquote>
            <Link to={mailHref(claim.id)}>{claim.subject || "Open source email"}</Link>
            {claim.received && <time className="chat-source-date" dateTime={claim.received}>
              Received {receivedTime(claim.received, turn.scope.timezone)}
            </time>}
          </div>)}
        </div> : !turn.scope.outside && !turn.localClaims?.length && <p>{!turn.scope.matched
          ? "No matching mail was found in this date range."
          : !turn.scope.readable ? turn.scope.refreshing ? "Matching emails are waiting to be refreshed. Try again after sync completes." : "The matching emails had no readable body text available for chat."
          : "I couldn’t find an answer supported by your email."}</p>}
        {!!turn.localClaims?.length && <LocalFindings items={turn.localClaims} expanded={!turn.claims?.length} mailHref={mailHref} />}
        {turn.insufficientEvidence && <small>These passages may help. They didn’t establish a direct answer.</small>}
      </article>)}
      {running && <div className="chat-turn"><p className="chat-question">{running.question}</p>
        <p role="status">{job.error ? "Answer status unavailable." : chatProgress(job.data)}</p>
      </div>}
      <span ref={latest} />
    </div>
    <ErrorText error={submit.error || failure || job.error} />
    {running && job.error && (job.error.status === 404
      ? <button className="secondary" onClick={() => { setDraft(running.question); setRunning(null); }}>Ask again</button>
      : <button className="secondary" onClick={() => job.refetch()}>Check again</button>)}
    <form className="mailbox-chat-form" onSubmit={event => {
      event.preventDefault();
      const question = draft.trim();
      if (!question || busy || confirmation) return;
      if (conversationId) send(question);
      else setConfirmation(question);
    }}>
      <label htmlFor="mailbox-question">Your question</label>
      <textarea id="mailbox-question" value={draft} onChange={event => setDraft(event.target.value)} disabled={busy || !!confirmation}
        onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }}
        placeholder="Give me the key information from today’s emails" maxLength={600} rows={3} required />
      {confirmation ? <div className="consent">
        <p>{demo ? "Start a chat with the sample mailbox?" : "Start a Gemini chat with seven days of cached mail? Gemini receives message details and bodies and stores the conversation for follow-ups. Verification codes and attachments stay out of the chat. Google may use unpaid API content to improve its products."}</p>
        <button className="primary" type="button" disabled={busy} onClick={() => send(confirmation)}>Start chat</button>
        <button className="secondary" type="button" disabled={busy} onClick={() => setConfirmation("")}>Cancel</button>
      </div> : <button className="primary" disabled={busy || !draft.trim()}>Ask mailbox</button>}
    </form>
  </div>;
}

function ChatCoverage({ turn }) {
  const { scope, coverage } = turn;
  if (scope.outside) return <p>Chat covers the past seven days. That date is outside the search window.</p>;
  const dateRange = scope.startTime && scope.endTime
    ? receivedTime(scope.startTime, scope.timezone) + " to " + receivedTime(scope.endTime, scope.timezone)
    : scope.from === scope.through ? scope.from : scope.from + " to " + scope.through;
  return <div className="chat-coverage">
    <p className="chat-scope">{dateRange} · {scope.timezone}</p>
    <p className="chat-scope">{scope.mode === "full-context" ? `${scope.matched} emails in context · ${scope.readable} readable bodies`
      : turn.direct ? "Answered from the local mail index" : scope.mode === "overview"
      ? `${scope.reviewed} of ${scope.matched} email bodies reviewed`
      : `${scope.readable} email bodies searched · ${scope.method === "hybrid" ? "Semantic and keyword search" : "Keyword search"} · ${scope.sources} sent as evidence`}</p>
    {scope.filters?.sender && <small>From {scope.filters.sender}</small>}
    {scope.filters?.subject && <small>Subject contains “{scope.filters.subject}”</small>}
    {!!scope.filters?.labels?.length && <small>{scope.filters.labels.map(label => label[0] + label.slice(1).toLowerCase()).join(" · ")}</small>}
    {scope.windowLimited && <small>Search limited to the past seven days.</small>}
    {coverage === "cache" && <small>Searched synced mail.</small>}
    {coverage === "partial" && <small>The weekly index may be incomplete. Check sync status.</small>}
  </div>;
}

function receivedTime(value, timezone) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(value));
}

function DirectMailAnswer({ turn, mailHref }) {
  const { total, items, keywordMatch } = turn.direct;
  const count = `${total} matching ${total === 1 ? "email" : "emails"}`;
  return <>
    <p>{turn.scope.mode === "existence" ? total ? `Yes. I found ${count}.` : "I found no matching mail in the index."
      : `I found ${count}.`}{keywordMatch && " Topic matches use keywords."}</p>
    {!!items.length && <ul className="chat-answer">{items.map(item => <li key={item.id} className="chat-claim">
      <Link to={mailHref(item.id)}>{item.subject || "Open source email"}</Link>
      {item.from && <small className="chat-source-date">{item.from}</small>}
      {item.received && <time className="chat-source-date" dateTime={item.received}>Received {receivedTime(item.received, turn.scope.timezone)}</time>}
    </li>)}</ul>}
    {items.length < total && <small>Showing {items.length} of {total} matches.</small>}
  </>;
}

function chatProgress(job) {
  if (job?.state !== "active") return "Question queued…";
  const progress = job.progress;
  if (progress?.phase === "answering") return "Preparing a cited answer…";
  return "Loading seven days of mail…";
}

function LocalFindings({ items, expanded, mailHref }) {
  const [limit, setLimit] = useState(12);
  return <details className="chat-local-findings" open={expanded || undefined}>
    <summary>{expanded ? "Local findings" : "More from the weekly index"} ({items.length})</summary>
    <div className="chat-answer">{items.slice(0, limit).map(item => <div key={item.id} className="chat-claim">
      <p>{item.text}</p>
      <Link to={mailHref(item.id)}>{item.subject || "Open source email"}</Link>
    </div>)}</div>
    {items.length > limit && <button className="secondary" onClick={() => setLimit(value => value + 12)}>Show more</button>}
  </details>;
}
