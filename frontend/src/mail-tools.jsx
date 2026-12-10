import React, { useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiOrigin } from "./api";
import { MailTimestamp } from "./mail-timestamp";

const draftPath = id => "/api/drafts/" + encodeURIComponent(id);
const addresses = value => value.split(/[;,]/).map(address => address.trim()).filter(Boolean);
const fileLimit = 5 * 1024 * 1024;
const modeLabels = { compose: "New message", reply: "Reply", replyAll: "Reply all", forward: "Forward" };

export function Drafts({ api, open, ErrorText }) {
  const drafts = useInfiniteQuery({
    queryKey: ["drafts"],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => api("/api/drafts?" + new URLSearchParams({ preview: "1", ...(pageParam && { page: pageParam }) }), { signal }),
    getNextPageParam: page => page.nextPageToken,
  });
  const rows = drafts.data?.pages.flatMap(page => page.drafts || []) ?? [];
  return <main className="reminders">
    <h1>Drafts</h1>
    {drafts.isPending && <p role="status">Loading drafts…</p>}
    <ErrorText error={drafts.error} />
    {drafts.isSuccess && !rows.length && <p>No drafts yet.</p>}
    {rows.map(draft => <button type="button" key={draft.id} className="draft-row evidence" onClick={() => open({ draftId: draft.id })}>
      <strong>{draft.subject || "(No subject)"}</strong>
      {draft.received && <p><MailTimestamp value={draft.received} /></p>}
      {draft.to && <p>To {draft.to}</p>}
      {draft.snippet && <p>{draft.snippet}</p>}
    </button>)}
    {drafts.hasNextPage && <button className="secondary" disabled={drafts.isFetchingNextPage} onClick={() => drafts.fetchNextPage()}>Load more</button>}
  </main>;
}

export function Composer({ entry, api, close, ErrorText }) {
  const dialog = useRef(null);
  const draft = useQuery({
    queryKey: ["draft", entry.draftId],
    enabled: !!entry.draftId,
    queryFn: ({ signal }) => api(draftPath(entry.draftId), { signal }),
  });
  React.useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="composer-dialog" aria-labelledby="compose-title" onCancel={event => event.preventDefault()}>
    <h2 id="compose-title">{entry.draftId ? "Edit draft" : modeLabels[entry.mode || "compose"]}</h2>
    {entry.draftId && !draft.data ? <>
      {draft.isPending && <p role="status">Loading draft…</p>}
      <ErrorText error={draft.error} />
      <button className="secondary" onClick={close}>Close</button>
    </> : <Editor entry={entry} original={draft.data?.message} api={api} close={close} ErrorText={ErrorText} />}
  </dialog>;
}

async function encodeFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return { name: file.name, base64: btoa(binary) };
}

function Editor({ entry, original, api, close, ErrorText }) {
  const client = useQueryClient();
  const mode = entry.mode || "compose";
  const reply = mode === "reply" || mode === "replyAll";
  const editableSubject = mode === "compose";
  const sourceHeaders = entry.source?.headers;
  const replyTo = sourceHeaders?.replyTo?.length ? sourceHeaders.replyTo : sourceHeaders?.from;
  const [fields, setFields] = useState({
    to: (original?.headers?.to || []).join(", "),
    cc: (original?.headers?.cc || []).join(", "),
    bcc: (original?.headers?.bcc || []).join(", "),
    subject: original?.subject ?? entry.source?.subject ?? "",
    text: original?.body ?? entry.text ?? "",
  });
  const [retained, setRetained] = useState(original?.attachments || []);
  const [files, setFiles] = useState([]);
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const operation = useRef(false);
  const draftId = useRef(entry.draftId);
  const closeEditor = () => {
    if (!dirty || uncertain || window.confirm("Discard your unsaved changes?")) close();
  };
  const refreshDrafts = () => client.invalidateQueries({ queryKey: ["drafts"] });
  const invalidateDraft = () => client.invalidateQueries({ queryKey: ["draft", draftId.current], refetchType: "none" });
  const payload = async () => ({
    mode, source: entry.source?.id, to: addresses(fields.to), cc: addresses(fields.cc), bcc: addresses(fields.bcc),
    subject: fields.subject, text: fields.text, files: await Promise.all(files.map(encodeFile)),
    keepFiles: retained.map(file => file.index),
  });
  const save = async () => {
    const id = draftId.current;
    const result = await api(id ? draftPath(id) : "/api/drafts", { method: id ? "PUT" : "POST", body: await payload() });
    draftId.current = result.id || id;
    if (id) {
      setRetained([...retained, ...files].map((file, index) => ({ name: file.name, size: file.size, index })));
      setFiles([]);
      setDirty(false);
    }
    invalidateDraft();
    refreshDrafts();
    return draftId.current;
  };
  const mutation = useMutation({
    mutationFn: async action => {
      if (action === "save") return save();
      if (action === "delete") return api(draftPath(draftId.current), { method: "DELETE" });
      if (!reply && ![fields.to, fields.cc, fields.bcc].some(value => addresses(value).length)) {
        throw new Error("Add at least one recipient before sending.");
      }
      const id = draftId.current && (dirty ? await save() : draftId.current);
      const body = id ? { draftId: id } : await payload();
      try {
        await api("/api/send", {
          method: "POST",
          headers: { "Idempotency-Key": crypto.randomUUID() },
          body: { ...body, confirm: true },
        });
      } catch (error) {
        if (!error.status || error.status === 409 || error.status >= 500) {
          setUncertain(true);
          throw new Error("Send outcome is uncertain. Check Gmail Sent before trying again.");
        }
        throw error;
      }
    },
    onSuccess: (_, action) => {
      invalidateDraft();
      refreshDrafts();
      if (action === "send") {
        client.invalidateQueries({ queryKey: ["mailbox"] });
        close("Message sent.");
      } else close(action === "save" ? "Draft saved." : "Draft deleted.");
    },
    onSettled: () => { operation.current = false; setConfirm(false); },
  });
  const run = action => {
    if (operation.current) return;
    operation.current = true;
    mutation.mutate(action);
  };
  function addFiles(event) {
    const selected = [...event.target.files];
    event.target.value = "";
    const next = [...files, ...selected];
    if (next.length + retained.length > 8 || [...next, ...retained].reduce((total, file) => total + file.size, 0) > fileLimit) {
      setNotice("Use up to 8 attachments with a combined size of 5 MiB.");
      return;
    }
    setNotice("");
    setFiles(next);
    setDirty(true);
  }
  const disabled = mutation.isPending || uncertain;
  const field = (key, label, maxLength) => <label>{label}
    <input value={fields[key]} maxLength={maxLength} onChange={event => {
      setFields({ ...fields, [key]: event.target.value });
      setDirty(true);
    }} />
  </label>;
  return <form className="compose-form" onSubmit={event => event.preventDefault()}>
    {original && <p>Draft edits are saved as plain text.</p>}
    <fieldset disabled={disabled || confirm}>
      {reply ? <p>To {replyTo?.join(", ") || entry.source.from}{mode === "replyAll" && " and other recipients"}</p> : field("to", "To")}
      {field("cc", "CC")}
      {field("bcc", "BCC")}
      {editableSubject ? field("subject", "Subject", 998) : <p>{mode === "forward" ? "Fwd: " : ""}{fields.subject || "(No subject)"}</p>}
      <label>Message<textarea value={fields.text} maxLength={200000} rows={9} onChange={event => { setFields({ ...fields, text: event.target.value }); setDirty(true); }} /></label>
      <label>Add attachments<input type="file" multiple onChange={addFiles} /></label>
      <ul className="compose-files">
        {retained.map(file => <li key={file.index}>{file.name} <button type="button" onClick={() => { setRetained(items => items.filter(item => item !== file)); setDirty(true); }}>Remove</button></li>)}
        {files.map((file, index) => <li key={index}>{file.name} <button type="button" onClick={() => { setFiles(items => items.filter((_, i) => i !== index)); setDirty(true); }}>Remove</button></li>)}
      </ul>
    </fieldset>
    {notice && <p role="alert">{notice}</p>}
    <ErrorText error={mutation.error} />
    {confirm && <div className="consent">
      <p>Send this message through Gmail?</p>
      <button type="button" className="primary" disabled={disabled} onClick={() => run("send")}>Confirm send</button>
      <button type="button" className="secondary" disabled={mutation.isPending} onClick={() => setConfirm(false)}>Cancel send</button>
    </div>}
    <div className="mail-actions">
      <button type="button" className="primary" disabled={disabled || confirm} onClick={() => setConfirm(true)}>Send</button>
      <button type="button" className="secondary" disabled={disabled || confirm} onClick={() => run("save")}>Save draft</button>
      {draftId.current && <button type="button" className="secondary" disabled={disabled || confirm} onClick={() => { if (window.confirm("Delete this Gmail draft?")) run("delete"); }}>Delete draft</button>}
      <button type="button" className="secondary" disabled={mutation.isPending} onClick={closeEditor}>Close</button>
    </div>
  </form>;
}

export function MessageActions({ mail, api, open, ErrorText, demo }) {
  const client = useQueryClient();
  const path = "/api/mail/" + encodeURIComponent(mail.id);
  const labels = mail.labels || [];
  const available = useQuery({ queryKey: ["labels"], queryFn: () => api("/api/labels") });
  const [label, setLabel] = useState("");
  const action = useMutation({
    mutationFn: body => api(path + "/action", { method: "POST", body }),
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: ["mail", mail.id] }), client.invalidateQueries({ queryKey: ["mailbox"] })]);
    },
  });
  const controls = [
    labels.includes("STARRED") ? ["unstar", "Unstar"] : ["star", "Star"],
    labels.includes("UNREAD") ? ["read", "Mark read"] : ["unread", "Mark unread"],
    ...(labels.includes("INBOX") ? [["archive", "Archive"]] : []),
    labels.includes("TRASH") ? ["restore", "Restore"] : ["trash", "Move to trash"],
  ];
  return <>
    <div className="mail-actions" aria-label="Message actions">
      {["reply", "replyAll", "forward"].map(mode => <button key={mode} className="secondary" onClick={() => open({ mode, source: mail })}>{modeLabels[mode]}</button>)}
      {controls.map(([name, label]) => <button key={name} className="secondary" disabled={action.isPending} onClick={() => action.mutate({ action: name })}>{label}</button>)}
      {!!available.data?.length && <><select aria-label="Mail label" value={label} onChange={event => setLabel(event.target.value)}>
        <option value="">Choose a label</option>
        {available.data.filter(item => item.type === "user").map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select><button className="secondary" disabled={!label || action.isPending} onClick={() => action.mutate({ action: labels.includes(label) ? "removeLabel" : "addLabel", label })}>{labels.includes(label) ? "Remove label" : "Add label"}</button></>}
    </div>
    <ErrorText error={action.error || available.error} />
    {!demo && !!mail.attachments?.length && <section className="mail-attachments"><h3>Attachments</h3><ul>
      {mail.attachments.map(file => <li key={file.index}><a href={apiOrigin + path + "/files/" + file.index}>{file.name}</a></li>)}
    </ul></section>}
  </>;
}

export function GeminiReply({ mail, api, open, ErrorText, demo }) {
  const [confirm, setConfirm] = useState(false);
  const [jobId, setJobId] = useState(null);
  const submit = useMutation({
    mutationFn: () => api("/api/ai/reply", { method: "POST", body: { id: mail.id, cloudConsent: "gemini" } }),
    onSuccess: ({ jobId }) => setJobId(jobId),
  });
  const job = useQuery({
    queryKey: ["job", jobId], enabled: !!jobId,
    queryFn: ({ signal }) => api("/api/jobs/" + encodeURIComponent(jobId), { signal }),
    refetchInterval: ({ state }) => state.error || ["completed", "failed"].includes(state.data?.state) ? false : 1200,
  });
  const state = job.data?.state;
  const busy = submit.isPending || (jobId && !job.error && !["completed", "failed"].includes(state));
  return <section className="reply-tools">
    <button className="secondary" disabled={busy || confirm} onClick={() => setConfirm(true)}>Draft reply with Gemini</button>
    {confirm && <div className="consent">
      <p>{demo ? "Generate a sample reply." : "Gemini will receive text from this email’s body to draft your reply. Attachments are excluded."}</p>
      <button className="primary" onClick={() => { setConfirm(false); setJobId(null); submit.mutate(); }}>{demo ? "Generate sample" : "Send to Gemini for reply"}</button>
      <button className="secondary" onClick={() => setConfirm(false)}>Cancel</button>
    </div>}
    {busy && <p role="status">Preparing reply…</p>}
    <ErrorText error={submit.error || job.error || (state === "failed" ? new Error(job.data.error || "Reply generation failed.") : null)} />
    {state === "completed" && <button className="primary" onClick={() => open({ mode: "reply", source: mail, text: job.data.result?.text || "" })}>Review generated reply</button>}
  </section>;
}
