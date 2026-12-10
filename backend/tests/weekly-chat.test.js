import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chatWithWeeklyMailbox } from "../src/weekly-chat.js";
import { gemini } from "../src/gemini.js";
import { Mail, redis, User } from "../src/store.js";

vi.mock("../src/store.js", () => ({
  env: {},
  Mail: { find: vi.fn() },
  User: { findById: vi.fn() },
  redis: { get: vi.fn(), set: vi.fn() },
}));
vi.mock("../src/gemini.js", () => ({
  model: () => "gemini-3.5-flash-lite", usesGemini: () => true,
  gemini: { continueChat: vi.fn() },
}));

const conversationId = "0b3510f8-917d-4059-a284-c608c0c979e3";
const request = { conversationId, cloudConsent: "gemini", question: "Which location is the workshop in?" };
const mail = {
  id: "workshop", subject: "Workshop update", received: new Date("2026-12-09T18:30:00Z"),
  from: "Events <events@example.test>", to: "me@example.test", cc: "team@example.test",
  body: "The workshop moved to Hall B. Check in at 10 AM.", bodyVersion: 3,
  labels: ["INBOX", "UNREAD"], thread: "thread",
};
const firstDay = { ...mail, id: "first-day", received: new Date("2026-12-03T18:30:00Z") };
const expired = { ...mail, id: "expired", received: new Date("2026-12-03T18:29:59Z") };
const verification = { ...mail, id: "verification", body: "Your verification code is 483493." };
const session = new Map();
const useMail = rows => Mail.find.mockReturnValue({ select: () => ({ lean: () => ({ cursor: () => rows }) }) });
const readSnapshot = () => JSON.parse(gemini.continueChat.mock.lastCall[0].split("\n")[0]);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-09T23:00:00Z"));
  useMail([mail, firstDay, expired, verification]);
  User.findById.mockResolvedValue({ timezone: "Asia/Kolkata" });
  session.clear();
  redis.get.mockImplementation(key => session.get(key));
  redis.set.mockImplementation((key, value) => { session.set(key, value); });
  gemini.continueChat.mockResolvedValue({
    id: "interaction",
    answer: { paragraphs: [{ text: "The workshop is in Hall B.", sources: [{ mailId: mail.id, quote: "The workshop moved to Hall B." }] }] },
  });
});
afterEach(() => vi.restoreAllMocks());

it("sends every in-window message with its full permitted content and returns a cited answer", async () => {
  const result = await chatWithWeeklyMailbox("owner", request);
  const snapshot = readSnapshot();
  expect(snapshot).toMatchObject({ from: "2026-12-04", through: "2026-12-10", timezone: "Asia/Kolkata" });
  expect(snapshot.emails.map(email => email.mailId)).toEqual(["first-day", "verification", "workshop"]);
  expect(snapshot.emails[2]).toMatchObject({
    subject: mail.subject, body: mail.body, senderName: "Events", senderEmail: "events@example.test",
    to: mail.to, cc: mail.cc, receivedAt: "2026-12-10T00:00:00.000+05:30", labels: mail.labels, threadId: "thread",
  });
  expect(JSON.stringify(snapshot)).not.toContain("483493");
  expect(result.paragraphs).toEqual([{ text: "The workshop is in Hall B.", sources: [expect.objectContaining({ id: "workshop" })] }]);
  expect(gemini.continueChat).toHaveBeenCalledTimes(1);
});

it("reuses the conversation without uploading mail again and refreshes it when the window rolls", async () => {
  await chatWithWeeklyMailbox("owner", request);
  const followup = { ...request, question: "What time do I check in?", earlierQuestions: [request.question] };
  await chatWithWeeklyMailbox("owner", followup);
  expect(gemini.continueChat.mock.lastCall[3]).toBe("interaction");
  expect(JSON.parse(gemini.continueChat.mock.lastCall[0])).toMatchObject({ question: followup.question });
  expect(gemini.continueChat.mock.lastCall[0]).not.toContain(mail.body);
  Date.now.mockReturnValue(Date.parse("2026-12-10T19:00:00Z"));
  await chatWithWeeklyMailbox("owner", followup);
  expect(gemini.continueChat.mock.lastCall[3]).toBeUndefined();
  expect(readSnapshot().emails.map(email => email.mailId)).toEqual(["verification", "workshop"]);
});

it("isolates conversations by owner and rejects invented or out-of-date recap citations", async () => {
  await chatWithWeeklyMailbox("owner", request);
  gemini.continueChat.mockResolvedValue({
    id: "another-interaction",
    answer: { paragraphs: [
      { text: "This did not happen today.", sources: [{ mailId: firstDay.id, quote: "" }] },
      { text: "Unsupported.", sources: [{ mailId: mail.id, quote: "Your interview is confirmed." }] },
      { text: "Missing message.", sources: [{ mailId: "invented", quote: "" }] },
    ] },
  });
  const result = await chatWithWeeklyMailbox("another-owner", { ...request, question: "Summarize today’s emails" });
  expect(gemini.continueChat.mock.lastCall[3]).toBeUndefined();
  expect(result.paragraphs).toEqual([]);
});
