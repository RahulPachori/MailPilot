import { DateTime } from "luxon";
import * as chrono from "chrono-node";
import { normalize } from "./core.js";
import { mailRetentionDays, retentionWindow } from "./mail-window.js";

const mailWords = /\b(?:emails?|mails?|messages?|mailbox|inbox)\b/i;
const summaryWords = /\b(?:overview|digest|summari[sz]e|summary|(?:key|main) (?:points|information|info|findings|updates|takeaways)|catch me up|what (?:did i miss|should i know))\b/i;
const dateWords = /\b(?:(today|yesterday)(?:['’]?s)?|(this week|last week)|(?:the )?(?:last|past) (\d{1,3}) (days?|hours?)|(?:last\s+|on\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\d{4}-\d{2}-\d{2})\b/i;
const receivedWords = /\b(?:receiv(?:e|ed)|incoming|(?:i|we) (?:got|get))\b/i;
const anaphora = /^(?:and\b|also\b|then\b|how about\b|what about\b)|\b(?:that mail|those emails|its|it|they|them|same)\b/i;
const stopWords = new Set("a all am an and are about any as by can could did do does each email emails every find for from get give got had has have highlights how i in inbox information is it its key latest list mail mails mailbox me message messages my newest of on or overview please point points receive received recent regarding said same say says show summarize summarise summary tell that the their them there these they this those to unread was were what when where which who why with would you".split(" "));
const stem = word => word.length > 4 && /s$/.test(word) && !/ss$/.test(word) ? word.slice(0, -1) : word;

export const wordList = text => (normalize(text || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).map(stem);
const terms = text => [...new Set(wordList(text).filter(word => word.length > 1 && !stopWords.has(word)))].slice(0, 16);
const concepts = [
  ["deadline", "due", "expires", "expiry", "cutoff", "submission"],
  ["job", "role", "position", "internship", "recruitment", "hiring", "vacancy", "employment"],
  ["payment", "invoice", "bill", "receipt", "charge", "refund", "reimburse"],
  ["interview", "screening", "assessment", "test", "evaluation"],
  ["meeting", "appointment", "schedule", "calendar", "invite", "reschedule"],
  ["travel", "flight", "ticket", "itinerary", "booking", "reservation"],
  ["shipment", "delivery", "tracking", "parcel", "package"],
  ["acceptance", "offer", "selection", "selected", "admitted", "approved"],
].map(group => group.map(stem));

function clockPart(text, day) {
  const part = /\b(morning|afternoon|evening|night)\b/i.exec(text)?.[1].toLowerCase();
  const interval = { morning: [0, 12], afternoon: [12, 17], evening: [17, 21], night: [21, 24] }[part];
  return interval ? {
    start: day.set({ hour: interval[0] }),
    end: interval[1] === 24 ? day.plus({ days: 1 }) : day.set({ hour: interval[1] }),
  } : null;
}

function mailboxDates(question, now, broad) {
  const today = now.startOf("day");
  const date = dateWords.exec(question);
  const canScope = receivedWords.test(question) || mailWords.test(question) || broad
    || /^(?:and\b|what about\b|how about\b)/i.test(question) || (date && question.replace(date[0], "").replace(/[?.!]/g, "").trim() === "");
  if (!canScope) return null;
  const beforeDate = date ? question.slice(0, date.index) : "";
  if (date && /\b(?:due|deadline(?:\s+(?:is|on|by))?|starts?|ends?|scheduled(?: for)?)\s*$/i.test(beforeDate)) return null;
  if (!date) {
    const morning = /\bthis (morning|afternoon|evening|night)\b/i.exec(question);
    if (morning) return { ...clockPart(morning[0], today), text: morning[0], stopsNow: true };
    const explicit = /\b(?:on|from|received)\s+((?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:,?\s+\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+\d{4})?)\b/i.exec(question);
    if (!explicit) return null;
    const source = chrono.parse(explicit[1], { instant: now.toJSDate(), timezone: now.offset })[0]?.start;
    if (!source?.isCertain("day") || !source.isCertain("month")) return null;
    let start = DateTime.fromObject({ year: source.get("year"), month: source.get("month"), day: source.get("day") }, { zone: now.zone });
    if (!source.isCertain("year") && start > today) start = start.minus({ years: 1 });
    return { start, end: start.plus({ days: 1 }), text: explicit[1] };
  }

  let start = today, end = today.plus({ days: 1 });
  if (date[1]?.toLowerCase() === "yesterday") {
    start = today.minus({ days: 1 }); end = today;
  } else if (date[2]) {
    start = today.startOf("week");
    if (date[2].toLowerCase() === "last week") { end = start; start = start.minus({ weeks: 1 }); }
  } else if (date[3]) {
    const amount = Math.max(Number(date[3]), 1);
    if (/^hour/i.test(date[4])) return { start: now.minus({ hours: amount }), end: now, text: date[0], timed: true };
    start = today.minus({ days: amount - 1 });
  } else if (date[5]) {
    const weekday = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].indexOf(date[5].toLowerCase()) + 1;
    const daysBack = (today.weekday - weekday + 7) % 7;
    start = today.minus({ days: daysBack || (/^last\b/i.test(date[0]) ? 7 : 0) });
    end = start.plus({ days: 1 });
  } else if (!date[1]) {
    start = DateTime.fromISO(date[0], { zone: now.zone });
    end = start.plus({ days: 1 });
  }
  const unit = /^(?:\s+)(morning|afternoon|evening|night)\b/i.exec(question.slice(date.index + date[0].length));
  if (unit && date[1]) return { ...clockPart(unit[0], start), text: date[0] + unit[0], timed: true };
  const range = /\b(since|after|before)\s*$/i.exec(beforeDate);
  if (range) {
    const operator = range[1].toLowerCase();
    if (operator === "before") { end = start; start = today.minus({ days: mailRetentionDays - 1 }); }
    else {
      if (operator === "after") start = end;
      end = today.plus({ days: 1 });
    }
    return { start, end, text: range[0] + date[0] };
  }
  return { start, end, text: date[0] };
}

function metadata(question, period) {
  const clean = period ? question.replace(period.text, " ") : question;
  const address = /\bfrom(?:\s+|:\s*)([\w.+-]+@[\w.-]+\.[a-z]{2,})\b/i.exec(clean);
  const named = /\bfrom\s+["“]([^"”]+)["”]/i.exec(clean)
    || /\b(?:emails?|mails?|messages?|anything|updates?|received|got|get)\s+from\s+([\p{L}\p{N} ._-]+?)(?=\s+(?:about|regarding|mentioning|with|that|on|in|did|do|have)\b|[?!,;]|$)/iu.exec(clean);
  const rawSender = (address || named)?.[1]?.trim();
  const sender = rawSender && /^(?:my|the|all|any|today|yesterday|this|last|past|emails?|mails?|messages?|inbox|mailbox)\b/i.test(rawSender) ? "" : rawSender;
  const subject = /(?:\bsubject(?:\s+(?:is|contains))?\s*[:=]?\s*)["“]([^"”]+)["”]/i.exec(clean);
  return {
    sender: sender || "", subject: subject?.[1]?.trim() || "",
    text: [sender ? (address || named)?.[0] : "", subject?.[0]].filter(Boolean).reduce((value, fragment) => value.replace(fragment, " "), clean),
  };
}

function labelFilters(question) {
  const sent = /\b(?:mail(?:s)?|emails?|messages?)\s+(?:(?:that|which)\s+)?(?:i|we)\s+sent\b|\bsent (?:folder|emails?|messages?)\b/i.test(question);
  const required = [
    ...(/\binbox\b/i.test(question) ? ["INBOX"] : []),
    ...(/\bunread\b/i.test(question) ? ["UNREAD"] : []),
    ...(/\bstarred\b/i.test(question) ? ["STARRED"] : []),
    ...(sent ? ["SENT"] : []),
  ];
  return { required, excluded: ["SPAM", "TRASH", ...(!sent && receivedWords.test(question) ? ["SENT", "DRAFT"] : [])] };
}

function metadataIntent(question) {
  if (/\b(?:how many|count|number of|total(?: number of)?)\b/i.test(question) && mailWords.test(question)) return "count";
  if (/^(?:did (?:i|we) (?:get|receive)|(?:is|are|was|were) there|(?:do|does) (?:i|my inbox) have|have i received)\b/i.test(question.trim())
    && !/\b(?:say|confirm|require|promise|approve)\b/i.test(question)) return "existence";
  if (/\b(?:list|show me|latest|newest|most recent|first|oldest)\b/i.test(question) && mailWords.test(question)) return "list";
  return null;
}

export function planChat(question, earlierQuestions, userZone, requestedAt) {
  const instant = requestedAt ? new Date(requestedAt) : undefined;
  const window = retentionWindow(userZone, instant && Number.isFinite(+instant) ? instant : undefined);
  const { now, start: earliest, end: latest } = window;
  const broad = summaryWords.test(question);
  const previous = earlierQuestions.at(-1);
  const ownPeriod = mailboxDates(question, now, broad);
  const shortDate = !!ownPeriod && /^(?:(?:what|how) about\s+|and\s+)?[?.!\s]*$/i.test(question.replace(ownPeriod.text, "").trim());
  const carry = !broad && Boolean(previous && (anaphora.test(question) || shortDate));
  const period = ownPeriod ?? (carry ? mailboxDates(previous, now, summaryWords.test(previous)) : null);
  let start = period?.start ?? earliest;
  let end = period?.end ?? latest;
  const windowLimited = start < earliest || end > latest;
  const outside = !start.isValid || !end.isValid || end <= earliest || start >= latest;
  if (!outside) {
    if (start < earliest) start = earliest;
    if (end > latest) end = latest;
  }

  const own = metadata(question, ownPeriod);
  const inherited = carry ? metadata(previous, mailboxDates(previous, now, summaryWords.test(previous))) : null;
  const sender = own.sender || inherited?.sender || "";
  const subject = own.subject || inherited?.subject || "";
  const content = own.text.replace(/\b(?:how many|count|number|total|list|show|first|oldest|starred|sent|from|anything|since|during|what did i miss)\b/gi, " ");
  const current = terms(content);
  const earlier = carry && !own.sender && !own.subject && !ownPeriod
    ? terms(inherited.text).filter(word => !current.includes(word)) : [];
  const selected = new Set([...current, ...earlier]);
  const related = new Set(concepts.filter(group => group.some(word => selected.has(word))).flat().filter(word => !selected.has(word)));
  const filters = labelFilters(shortDate && previous ? previous : question);
  const direct = metadataIntent(shortDate && previous ? previous : question);
  const mode = direct && (direct === "count" || mailWords.test(question) || sender || shortDate) && !broad ? direct
    : broad || (!current.length && !earlier.length) ? "overview" : "retrieval";
  const amount = /\b(?:latest|newest|most recent|first|oldest)\s+(\d{1,2})\b/i.exec(question)?.[1];
  const listLimit = amount ? Math.max(1, Math.min(25, Number(amount)))
    : /\b(?:latest|newest|most recent|first|oldest)\s+(?:email|mail|message)\b/i.test(question) ? 1 : 12;

  return {
    now, start, end, outside, windowLimited, current, earlier, related, mode,
    overview: mode === "overview", timed: !!(period?.timed || period?.stopsNow),
    sender, subject, listLimit, oldestFirst: /\b(?:first|oldest)\b/i.test(question),
    topic: broad ? terms(content.replace(summaryWords, "").replace(/\b(?:top\s+\d+|updates?|findings?|takeaways?|info|digest|overview|summary|important|main|key)\b/gi, " ")) : [],
    ambiguous: mode === "retrieval" && !sender && !subject && (mailWords.test(question) || (current.length <= 6 && !related.size)),
    ...filters,
  };
}

export function matchesTopic(mail, plan) {
  if (!plan.current.length) return true;
  const text = new Set(wordList([mail.subject, mail.from, mail.body].filter(Boolean).join("\n")));
  return plan.current.every(term => text.has(term));
}

export function matchesMetadata(mail, plan) {
  const raw = normalize(mail.from || "").toLowerCase();
  const wanted = normalize(plan.sender).toLowerCase();
  const address = raw.match(/[\w.+-]+@[\w.-]+\.[\w-]+/)?.[0];
  const bySender = !wanted || (wanted.includes("@") ? address === wanted
    : wordList(wanted).every(word => wordList(raw).includes(word)));
  return bySender && (!plan.subject || normalize(mail.subject || "").toLowerCase().includes(normalize(plan.subject).toLowerCase()));
}
