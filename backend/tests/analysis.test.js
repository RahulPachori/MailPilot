import { beforeEach, describe, expect, it, vi } from "vitest";
import { analyze, dates } from "../src/analysis.js";
import { gemini } from "../src/gemini.js";
import { Item, Mail, User } from "../src/store.js";

vi.mock("../src/store.js", () => ({
  env: { AI_PROVIDER: "gemini" },
  Item: { updateOne: vi.fn(), findOne: vi.fn() },
  Mail: { findOne: vi.fn(), exists: vi.fn(), updateOne: vi.fn() },
  User: { findById: vi.fn(), exists: vi.fn() },
  emit: vi.fn(),
}));
vi.mock("../src/gemini.js", () => ({ usesGemini: () => true, gemini: { generateStructured: vi.fn() } }));

const quote = "Please submit your portfolio by Friday at 5 PM.";
const modelResult = {
  summary: "A portfolio submission is requested.",
  priority: "HIGH",
  category: "WORK",
  replyRequired: true,
  actionRequired: true,
  reminders: [{ title: "Submit portfolio", type: "TASK", sourceQuote: quote, dateText: "Friday at 5 PM", change: "NEW", confidence: 1 }],
  insights: [],
};
const message = {
  id: "message", subject: "Portfolio review", body: quote, hash: "content-hash", bodyVersion: 3,
  labels: [], received: new Date("2026-12-07T08:00:00Z"),
};

beforeEach(() => {
  vi.resetAllMocks();
  Mail.findOne.mockResolvedValue(message);
  Mail.exists.mockResolvedValue(true);
  User.findById.mockResolvedValue({ timezone: "Asia/Kolkata" });
  User.exists.mockResolvedValue(true);
  Item.findOne.mockReturnValue({ lean: async () => null });
  gemini.generateStructured.mockResolvedValue(modelResult);
});

describe("Gemini analysis persistence", () => {
  it("skips automatic jobs and jobs without Gemini consent", async () => {
    await analyze("owner", message.id, false, "gemini");
    await analyze("owner", message.id, true);
    expect(gemini.generateStructured).not.toHaveBeenCalled();
    expect(Mail.updateOne).not.toHaveBeenCalled();
  });

  it("saves only evidence present in the email and uses its original timestamp", async () => {
    gemini.generateStructured.mockResolvedValue({
      ...modelResult,
      insights: [{ title: "Unsupported", type: "FACT", sourceQuote: "Unsupported sentence" }],
    });
    await analyze("owner", message.id, true, "gemini");
    expect(Item.updateOne).toHaveBeenCalledTimes(1);
    expect(Item.updateOne.mock.calls[0][1].$setOnInsert).toMatchObject({
      source: message.id, sourceQuote: quote, dueAt: new Date("2026-12-11T11:30:00Z"),
    });
    expect(Mail.updateOne.mock.calls[0][1].stage).toBe("done");
  });

  it("leaves no new reminders if a later chunk fails", async () => {
    Mail.findOne.mockResolvedValue({ ...message, body: quote + " More text.".repeat(450) });
    gemini.generateStructured.mockResolvedValueOnce(modelResult).mockRejectedValueOnce(Error("rate limit"));
    await expect(analyze("owner", message.id, true, "gemini")).rejects.toThrow("rate limit");
    expect(Item.updateOne).not.toHaveBeenCalled();
    expect(Mail.updateOne).not.toHaveBeenCalled();
  });
  it("recovers a concrete deadline from verified action wording", async () => {
    gemini.generateStructured.mockResolvedValue({
      ...modelResult, reminders: [{ ...modelResult.reminders[0], dateText: "" }],
    });
    await analyze("owner", message.id, true, "gemini");
    expect(Item.updateOne.mock.calls[0][1].$setOnInsert).toMatchObject({
      sourceSubject: message.subject, dateText: "Friday at 5 PM.", dueAt: new Date("2026-12-11T11:30:00Z"),
    });
  });

  it("uses calendar days and only retains times that were stated", () => {
    const day = "within 10 days";
    const timed = "within 10 days at 5:30 PM IST";
    expect(dates(day, day, message.received, "Asia/Kolkata")).toMatchObject({
      dateOnly: "2026-12-17", datePrecision: "DATE_ONLY",
    });
    expect(dates(timed, timed, message.received, "Asia/Kolkata")).toMatchObject({
      dueAt: new Date("2026-12-17T12:00:00Z"), datePrecision: "DATETIME",
    });
    expect(dates("at 5 PM", "Submit at 5 PM", message.received, "Asia/Kolkata")).toMatchObject({
      datePrecision: "UNKNOWN", needsReview: true,
    });
  });

  it("does not replace a previously edited title or deadline", async () => {
    const updatedAt = new Date("2026-12-09T10:00:00Z");
    Item.findOne.mockReturnValue({
      lean: async () => ({ key: "original", createdAt: message.received, updatedAt }),
    });
    await analyze("owner", message.id, true, "gemini");
    expect(Item.updateOne).toHaveBeenCalledWith(
      { owner: "owner", key: "original", updatedAt }, { sourceSubject: message.subject }, { timestamps: false },
    );
  });
});
