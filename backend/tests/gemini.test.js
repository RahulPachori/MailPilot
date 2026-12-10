import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { gemini } from "../src/gemini.js";
import { env } from "../src/store.js";

vi.mock("../src/store.js", () => ({ env: {} }));
beforeEach(() => { env.GEMINI_API_KEY = "synthetic-key"; });
afterEach(() => { vi.unstubAllGlobals(); });

it("posts a structured Gemini request with the key in a header and validates the response", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    candidates: [{ finishReason: "STOP", content: { parts: [{ thought: true, text: "ignored" }, { text: '{"answer":"Friday"}' }] } }],
  })));
  vi.stubGlobal("fetch", fetch);
  await expect(gemini.generateStructured('{"subject":"Deadline","body":"Friday"}', z.object({ answer: z.string() }), { attempts: 1, maxTokens: 250 })).resolves.toEqual({ answer: "Friday" });
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
  expect(options.headers["x-goog-api-key"]).toBe("synthetic-key");
  expect(JSON.parse(options.body).generationConfig).toMatchObject({ responseMimeType: "application/json", maxOutputTokens: 250, responseJsonSchema: { type: "object" } });
});

it("marks Gemini quota failures without repeating the request", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response("", { status: 429, headers: { "retry-after": "30" } }));
  vi.stubGlobal("fetch", fetch);
  await expect(gemini.generateStructured("synthetic", z.object({ ok: z.boolean() }))).rejects.toMatchObject({ rateLimited: true, retryAfterMs: 30000 });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("retries a transient 503 and returns the recovered answer", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "Friday" }] } }],
    })));
  vi.stubGlobal("fetch", fetch);
  await expect(gemini.generateText("Synthetic mail")).resolves.toBe("Friday");
  expect(fetch).toHaveBeenCalledTimes(2);
});
