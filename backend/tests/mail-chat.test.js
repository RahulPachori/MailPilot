import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatRequest, chatWithMailbox } from "../src/mail-chat.js";
import { quantize } from "../src/mail-chat-index.js";
import { Mail, User } from "../src/store.js";
import { gemini } from "../src/gemini.js";

vi.mock("../src/store.js", () => ({
  env: { AI_PROVIDER: "gemini" }, Mail: { find: vi.fn() }, User: { findById: vi.fn() },
}));
vi.mock("../src/gemini.js", () => ({ usesGemini: () => true, gemini: { generateStructured: vi.fn() } }));

const requestTime = "2026-12-09T21:00:00Z";
const midnight = "2026-12-09T18:30:00Z";
const todayQuestion = "give me key information from all the mails i got today";
const mail = (id, received, body, extra = {}) => ({
  id, received: new Date(received), subject: id, from: "Hiring team", body, bodyVersion: 3, labels: ["INBOX"], ...extra,
});
const oldAgoda = mail("Agoda application", "2026-11-20T09:00:00Z", "Application received by Agoda.");
const nowMail = mail("Workshop update", midnight, "The workshop moved to Hall B. Check in at 10 AM.");
const previousMail = mail("Redwood assessment", "2026-12-07T08:00:00Z", "The Redwood assessment takes 45 minutes.");
const ask = (question, earlierQuestions = []) => ({ question, earlierQuestions, requestedAt: requestTime, cloudConsent: "gemini" });
const useCache = rows => Mail.find.mockReturnValue({ select: () => ({ lean: () => ({ cursor: () => rows }) }) });
const modelInput = prompt => JSON.parse(prompt.slice(prompt.lastIndexOf("\n") + 1));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(requestTime));
  User.findById.mockResolvedValue({ connected: true, timezone: "Asia/Kolkata", mailWindowZone: "Asia/Kolkata", backfilled: true, lastSync: new Date(requestTime) });
  useCache([oldAgoda, nowMail, previousMail]);
  gemini.generateStructured.mockImplementation(async prompt => ({
    claims: modelInput(prompt).sources.map(({ source, body }) => ({
      text: body.slice(0, 60).trim(), source, quote: body.slice(0, 60).trim(),
    })),
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("weekly mailbox chat", () => {
  it("requires consent before reading mail", async () => {
    expect(chatRequest.safeParse({ question: "Any deadlines?" }).success).toBe(false);
    await expect(chatWithMailbox("owner", { question: "Any deadlines?" })).rejects.toThrow();
    expect(Mail.find).not.toHaveBeenCalled();
  });

  it("reviews today's body text from the local index and never includes November or the prior day", async () => {
    useCache([oldAgoda, previousMail, nowMail, mail("prior day", "2026-12-09T18:29:59.999Z", "Prior day details.")]);
    const result = await chatWithMailbox("owner", ask(todayQuestion, ["What did Agoda say?"]));
    expect(result.scope).toMatchObject({ from: "2026-12-10", through: "2026-12-10", matched: 1, reviewed: 1 });
    expect(result.claims.map(claim => claim.id)).toEqual([nowMail.id]);
    expect(Mail.find).toHaveBeenCalledWith(expect.objectContaining({ owner: "owner", received: {
      $gte: new Date(midnight), $lt: new Date("2026-12-10T18:30:00Z"),
    } }));
    expect(gemini.generateStructured.mock.calls[0][0]).not.toMatch(/Agoda|Prior day details/);
  });

  it.each(["yesterdays", "yesterday's", "yesterday’s"])("treats key findings from %s mail as a daily overview", async period => {
    const yesterday = mail("Yesterday update", "2026-12-09T12:00:00Z", "The workshop moved to Hall B at 10 AM.");
    useCache([oldAgoda, previousMail, nowMail, yesterday]);
    const result = await chatWithMailbox("owner", ask("give me key findings from my " + period + " mails"));
    expect(result.scope).toMatchObject({ from: "2026-12-09", through: "2026-12-09", mode: "overview", reviewed: 1 });
    expect(result.claims.map(claim => claim.id)).toEqual([yesterday.id]);
  });

  it("scans all 30 bodies locally, finds a detail at the end of a long mail, and uses one Gemini call", async () => {
    const detail = "FINAL ACTION: Pay INR 150 by Friday.";
    const rows = Array.from({ length: 30 }, (_, index) => mail("email-" + index, midnight, "Specific content for email " + index));
    rows[29].body = "Opening material. ".repeat(300) + detail;
    useCache(rows);
    const result = await chatWithMailbox("owner", ask(todayQuestion));
    expect(gemini.generateStructured).toHaveBeenCalledTimes(1);
    expect(modelInput(gemini.generateStructured.mock.calls[0][0]).sources.some(source => source.body.includes(detail))).toBe(true);
    expect(result.scope).toMatchObject({ matched: 30, readable: 30, reviewed: 30 });
    expect(new Set([...result.claims, ...result.localClaims].map(entry => entry.id)).size).toBe(30);
  });

  it("ranks persisted embeddings locally even without any matching keywords", async () => {
    const relevant = mail("Travel", midnight, "Departure moved to 4 PM from T2.");
    relevant.chatPassages = [{ from: 0, to: relevant.body.length, vector: quantize([1, 0]) }];
    relevant.chatEmbeddingModel = "all-minilm";
    useCache([relevant]);
    const embed = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ embeddings: [[1, 0]] }) });
    vi.stubGlobal("fetch", embed);
    const result = await chatWithMailbox("owner", ask("Has the aircraft itinerary changed?"));
    expect(result.scope.method).toBe("hybrid");
    expect(result.claims[0].id).toBe(relevant.id);
    expect(embed.mock.calls[0][0].href).toBe("http://127.0.0.1:11434/api/embed");
  });

  it("never sends a verification email or code to Gemini", async () => {
    const verification = mail("Please verify your device", midnight, "Your verification code is 123456.");
    useCache([verification, nowMail]);
    const result = await chatWithMailbox("owner", ask(todayQuestion));
    expect(gemini.generateStructured.mock.calls[0][0]).not.toMatch(/123456|verify your device/);
    expect(result.localClaims).toEqual([expect.objectContaining({ id: verification.id, quote: null })]);
  });

  it("displays an actual bootcamp excerpt even when model output attaches an invented interview claim", async () => {
    const bootcamp = mail("AWS Bootcamp", midnight, "Join the AWS Student AI Bootcamp to attend four free live sessions.");
    useCache([bootcamp]);
    gemini.generateStructured.mockResolvedValue({ claims: [
      { source: 1, quote: bootcamp.body, text: "An interview has been scheduled with an assigned interviewer." },
      { source: 1, quote: "An interview has been scheduled." },
    ] });
    const result = await chatWithMailbox("owner", ask(todayQuestion));
    expect(result.claims).toEqual([expect.objectContaining({ id: bootcamp.id, text: bootcamp.body })]);
  });

  it("does not expose old indexed body text while Gmail is being re-synced", async () => {
    useCache([mail("Bootcamp", midnight, "An interview has been scheduled.", { bodyVersion: undefined })]);
    const result = await chatWithMailbox("owner", ask(todayQuestion));
    expect(result.scope.readable).toBe(0);
    expect(result.claims).toEqual([]);
    expect(result.localClaims).toEqual([]);
    expect(gemini.generateStructured).not.toHaveBeenCalled();
  });

  it("does not broaden an out-of-range date or unsupported lookup", async () => {
    expect((await chatWithMailbox("owner", ask("Summarize my mails from 2026-11-20"))).scope.outside).toBe(true);
    expect(Mail.find).not.toHaveBeenCalled();
    expect((await chatWithMailbox("owner", ask("Find the Iceland volcano permit"))).claims).toEqual([]);
    expect(gemini.generateStructured).not.toHaveBeenCalled();
  });

  it("counts unread messages by received date without sending any email to Gemini", async () => {
    const unread = mail("Action needed", "2026-12-09T08:00:00Z", "", { labels: ["INBOX", "UNREAD"] });
    const sent = mail("Outgoing", "2026-12-09T08:00:00Z", "", { labels: ["SENT", "UNREAD"] });
    const read = mail("Already read", "2026-12-09T08:00:00Z", "");
    useCache([unread, sent, read, nowMail]);
    const result = await chatWithMailbox("owner", ask("How many unread emails did I receive yesterday?"));
    expect(result.scope).toMatchObject({ mode: "count", from: "2026-12-09", through: "2026-12-09", filters: { labels: ["UNREAD"] } });
    expect(result.direct).toMatchObject({ total: 1, keywordMatch: false, items: [{ id: unread.id }] });
    expect(gemini.generateStructured).not.toHaveBeenCalled();
  });

  it("answers sender and latest-message lookups from metadata and preserves the scope in a follow-up", async () => {
    const latest = mail("Late reply", midnight, "", { from: "Acme Team <jobs@acme.example>" });
    const yesterday = mail("Yesterday reply", "2026-12-09T08:00:00Z", "", { from: "Acme Team <jobs@acme.example>" });
    const unrelated = mail("Other", midnight, "", { from: "Other <jobs@other.example>" });
    useCache([yesterday, latest, unrelated]);
    const question = "Show me the latest email from jobs@acme.example";
    const result = await chatWithMailbox("owner", ask(question));
    expect(result.direct).toMatchObject({ total: 2, items: [{ id: latest.id }] });
    const followup = await chatWithMailbox("owner", ask("And yesterday?", [question]));
    expect(followup.scope).toMatchObject({ mode: "list", from: "2026-12-09", filters: { sender: "jobs@acme.example" } });
    expect(followup.direct.items.map(item => item.id)).toEqual([yesterday.id]);
    expect(gemini.generateStructured).not.toHaveBeenCalled();
  });

  it("handles date ranges separately from due dates mentioned in the question", async () => {
    const result = await chatWithMailbox("owner", ask("Count messages in my inbox since Monday"));
    expect(result.scope).toMatchObject({ from: "2026-12-07", through: "2026-12-10", mode: "count" });
    const lookup = await chatWithMailbox("owner", ask("What deadlines are due today in my emails?"));
    expect(lookup.scope).toMatchObject({ from: "2026-12-04", through: "2026-12-10", mode: "retrieval" });
  });

  it("uses local semantic intent when a mailbox overview is phrased indirectly", async () => {
    const row = { ...nowMail, chatEmbeddingModel: "all-minilm" };
    useCache([row]);
    const embed = vi.fn().mockImplementation(async (_url, options) => {
      const { input } = JSON.parse(options.body);
      const embeddings = input.length > 1 ? [[1, 0], [1, 0], [0, 1], [0, 1]] : [[1, 0]];
      return { ok: true, json: async () => ({ embeddings }) };
    });
    vi.stubGlobal("fetch", embed);
    const result = await chatWithMailbox("owner", ask("Could you fill me in on my inbox?"));
    expect(result.scope.mode).toBe("overview");
    expect(result.claims[0].id).toBe(row.id);
    expect(gemini.generateStructured).toHaveBeenCalledTimes(1);
  });

  it("returns local findings after quota and avoids repeated requests during the cooldown", async () => {
    gemini.generateStructured.mockRejectedValue(Object.assign(Error("Rate limit"), { rateLimited: true }));
    const result = await chatWithMailbox("owner", ask(todayQuestion));
    expect(result.localOnly).toBe(true);
    expect(result.localClaims.map(item => item.id)).toEqual([nowMail.id]);
    const repeat = await chatWithMailbox("owner", ask(todayQuestion));
    expect(repeat.localClaims).toEqual(result.localClaims);
    const lookup = await chatWithMailbox("owner", ask("Where is the workshop?"));
    expect(lookup.localClaims.map(item => item.id)).toEqual([nowMail.id]);
    expect(gemini.generateStructured).toHaveBeenCalledTimes(1);
  });

  it("keeps tracking strings out of fallback cards, even when a passage starts mid-URL", async () => {
    const token = "IRtaNXvLzQqxa9kQEH0ltDsijyYhurfplukfV5M0xqceDSFTIgVfeczGmm";
    const update = mail("Invitation", midnight, token + "]\nThe workshop registration closes on Friday.");
    const trackingOnly = mail("Campaign", midnight, token);
    useCache([update, trackingOnly]);
    const result = await chatWithMailbox("owner", ask(todayQuestion));
    expect(result.localClaims).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: update.id, text: "The workshop registration closes on Friday." }),
      expect.objectContaining({ id: trackingOnly.id, text: "Open the email to read the full message." }),
    ]));
    expect(JSON.stringify(result)).not.toContain(token);
  });
});
