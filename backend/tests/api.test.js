import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { base, errors } from "../src/http.js";
vi.mock("../src/store.js", () => ({
  env: {},
  User: {},
  Mail: {},
  Item: {},
  emit: vi.fn(),
}));
import { dates, ollama, demoProvider } from "../src/analysis.js";
import { z } from "zod";
const app = base(
  "http://localhost:5173",
  "http://localhost:4000/auth/callback",
);
app.post("/write", (req, res) => res.sendStatus(204));
app.use(errors);
describe("API boundary", () => {
  it("serves a public health check", async () => {
    expect((await request(app).get("/health")).body.status).toBe("up");
  });
  it("rejects writes missing the custom header", async () => {
    expect((await request(app).post("/write")).status).toBe(403);
  });
  it("rejects cross-origin writes even with the header", async () => {
    expect(
      (
        await request(app)
          .post("/write")
          .set("Origin", "https://example.org")
          .set("X-MailPilot", "1")
      ).status,
    ).toBe(403);
  });
  it("accepts an explicit local write", async () => {
    expect(
      (await request(app).post("/write").set("X-MailPilot", "1")).status,
    ).toBe(204);
  });
});
describe("AI and date handling", () => {
  const received = new Date("2026-12-01T22:00:00Z");
  it("resolves tomorrow using the India-local receipt date", () => {
    const d = dates(
      "tomorrow at 5 PM",
      "Due tomorrow at 5 PM",
      received,
      "Asia/Kolkata",
    );
    expect(d.dueAt.toISOString()).toBe("2026-12-03T11:30:00.000Z");
  });
  it("preserves precision and ambiguous dates", () => {
    expect(
      dates("tomorrow", "tomorrow", received, "Asia/Kolkata"),
    ).toMatchObject({ dateOnly: "2026-12-03", datePrecision: "DATE_ONLY" });
    expect(dates("02/03", "02/03", received, "UTC").needsReview).toBe(true);
  });
  it("retries malformed output once", async () => {
    const m = vi
      .spyOn(ollama, "generateText")
      .mockResolvedValueOnce("oops")
      .mockResolvedValueOnce('{"n":1}');
    expect(
      await ollama.generateStructured("test", z.object({ n: z.number() })),
    ).toEqual({ n: 1 });
    expect(m).toHaveBeenCalledTimes(2);
    m.mockRestore();
  });
  it("provides deterministic explicit demo embeddings", async () => {
    expect(await demoProvider.embed("assignment")).toEqual(
      await demoProvider.embed("assignment"),
    );
  });
});
