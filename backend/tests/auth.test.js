import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { base, errors } from "../src/http.js";
import { authRoutes } from "../src/auth.js";
import { env, redis, Session, User } from "../src/store.js";

vi.mock("googleapis", () => ({
  google: { auth: { OAuth2: class {
    generateAuthUrl(options) {
      return "https://accounts.google.com/o/oauth2/auth?" + new URLSearchParams({
        state: options.state, prompt: options.prompt,
        code_challenge: options.code_challenge,
      });
    }
    async getToken() {
      return { tokens: {
        id_token: "synthetic",
        refresh_token: "synthetic",
        scope: "https://www.googleapis.com/auth/gmail.modify",
      } };
    }
    async verifyIdToken() {
      return { getPayload: () => ({ email: "user@example.test", sub: "google-account", email_verified: true }) };
    }
  } } },
}));
vi.mock("../src/store.js", () => ({
  env: {
    ORIGIN: "http://localhost:5173",
    CALLBACK: "http://localhost:4000/auth/callback",
    LOGIN_SUCCESS_URL: "http://localhost:5173/inbox",
    JWT_SECRET: "test-secret-that-is-long-enough-for-jwt",
    ENCRYPTION_KEY: "1".repeat(64),
  },
  redis: { set: vi.fn(), getdel: vi.fn() },
  User: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
  Session: { create: vi.fn(), deleteOne: vi.fn() },
  Mail: {}, Item: {}, Notice: {}, Send: {},
  queueSync: vi.fn(async () => {}),
  log: { warn: vi.fn() },
}));

const app = base(env.ORIGIN, env.CALLBACK);
authRoutes(app);
app.use(errors);

beforeEach(() => {
  vi.clearAllMocks();
  redis.getdel.mockImplementation(async () => redis.set.mock.calls[0]?.[1]);
  User.findOne.mockReturnValue({ select: vi.fn(async () => null) });
  User.findOneAndUpdate.mockResolvedValue({ _id: "app-user" });
  Session.create.mockResolvedValue({ _id: "session", owner: "app-user" });
});

async function begin(screen) {
  const started = await request(app).get("/auth/google").query({ screen }).expect(302);
  const url = new URL(started.headers.location);
  expect(url.searchParams.get("prompt")).toBe("select_account consent");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
  return {
    state: url.searchParams.get("state"),
    cookie: started.headers["set-cookie"][0].split(";")[0],
  };
}

describe("Google authentication screens", () => {
  it.each(["signup", "login"])("uses the same verified account identity for %s", async (screen) => {
    const { state, cookie } = await begin(screen);
    const result = await request(app).get("/auth/callback").set("Cookie", cookie)
      .query({ state, code: "synthetic" }).expect(302);
    expect(result.headers.location).toBe(env.LOGIN_SUCCESS_URL);
    expect(result.headers["set-cookie"]).toEqual(expect.arrayContaining([
      expect.stringMatching(/^access=.+HttpOnly/),
      expect.stringMatching(/^refresh=.+HttpOnly/),
    ]));
    expect(User.findOneAndUpdate).toHaveBeenCalledWith(
      { sub: "google-account" },
      expect.objectContaining({ email: "user@example.test", connected: true }),
      { upsert: true, new: true },
    );
  });

  it("returns a cancelled signup to its screen", async () => {
    const { state, cookie } = await begin("signup");
    const result = await request(app).get("/auth/callback").set("Cookie", cookie)
      .query({ state, error: "access_denied" }).expect(302);
    expect(result.headers.location).toBe(env.ORIGIN + "/signup?authError=cancelled");
    expect(Session.create).not.toHaveBeenCalled();
  });

  it("rejects mismatched OAuth state before reading the stored flow", async () => {
    const { cookie } = await begin("login");
    const result = await request(app).get("/auth/callback").set("Cookie", cookie)
      .query({ state: "mismatched", code: "synthetic" }).expect(302);
    expect(result.headers.location).toBe(env.ORIGIN + "/login?authError=expired");
    expect(redis.getdel).not.toHaveBeenCalled();
    expect(Session.create).not.toHaveBeenCalled();
  });
});
