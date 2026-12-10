import { google } from "googleapis";
import jwt from "jsonwebtoken";
import { createHash } from "node:crypto";
import {
  env,
  redis,
  User,
  Session,
  Mail,
  Item,
  Notice,
  Send,
  queueSync,
  log,
} from "./store.js";
import { seal, unseal, hash, nonce, fail } from "./core.js";
import { mailBodyVersion } from "./mail-body.js";
const client = () =>
  new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.CALLBACK,
  );
const gmailScope = "https://www.googleapis.com/auth/gmail.modify",
  calendarScope = "https://www.googleapis.com/auth/calendar.events";
const cookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: env.NODE_ENV === "production",
  path: "/",
};
export async function identity(cookies) {
  try {
    const { sid, sub } = jwt.verify(cookies?.access, env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    if (
      await Session.exists({
        _id: sid,
        owner: sub,
        expires: { $gt: new Date() },
      })
    )
      return sub;
  } catch {}
  throw fail(401, "Sign in or refresh your session");
}
function access(res, s) {
  res.cookie(
    "access",
    jwt.sign({ sid: String(s._id) }, env.JWT_SECRET, {
      subject: s.owner,
      expiresIn: "15m",
      algorithm: "HS256",
    }),
    { ...cookie, maxAge: 900000 },
  );
}
async function login(res, u) {
  const token = nonce(),
    maxAge = 30 * 86400000;
  const s = await Session.create({
    owner: String(u._id),
    token: hash(token),
    expires: new Date(Date.now() + maxAge),
  });
  access(res, s);
  res.cookie("refresh", token, { ...cookie, maxAge });
}
export async function googleClient(owner) {
  const user = await User.findById(owner).select("+credentials");
  if (!user?.credentials || !user.connected)
    throw fail(409, "Connect Gmail first");
  let tokens = unseal(user.credentials, env.ENCRYPTION_KEY);
  if (!tokens.access_token || tokens.expiry_date < Date.now() + 60000) {
    const key = "refresh-" + owner,
      lock = nonce();
    if (!(await redis.set(key, lock, "PX", 60000, "NX")))
      throw fail(503, "Credential renewal in progress. Retry shortly.");
    try {
      const latest = await User.findById(owner).select("+credentials");
      tokens = unseal(latest.credentials, env.ENCRYPTION_KEY);
      if (!tokens.access_token || tokens.expiry_date < Date.now() + 60000) {
        const c = client();
        c.setCredentials(tokens);
        const { credentials } = await c.refreshAccessToken();
        tokens = {
          ...credentials,
          refresh_token: credentials.refresh_token || tokens.refresh_token,
        };
        await User.updateOne(
          { _id: owner, credentials: latest.credentials },
          { $set: { credentials: seal(tokens, env.ENCRYPTION_KEY) } },
        );
      }
    } catch (e) {
      if (e.response?.data?.error === "invalid_grant") {
        await User.updateOne({ _id: owner }, { connected: false });
        throw fail(401, "Google consent expired. Reconnect Gmail.");
      }
      throw e;
    } finally {
      await redis.eval(
        "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end",
        1,
        key,
        lock,
      );
    }
  }
  const c = client();
  c.setCredentials({ access_token: tokens.access_token });
  return c;
}
export function authRoutes(app) {
  app.get("/auth/google", async (req, res) => {
    const calendar = req.query.calendar === "1",
      owner = calendar ? await identity(req.cookies) : null,
      screen = (calendar ? req.query.screen === "settings" : ["login", "signup"].includes(req.query.screen))
        ? req.query.screen
        : null;
    const state = nonce(),
      verifier = nonce();
    await redis.set(
      "oauth-" + state,
      JSON.stringify({ verifier, owner, calendar, screen }),
      "EX",
      600,
    );
    res.cookie("oauth", state, { ...cookie, maxAge: 600000 });
    res.redirect(
      client().generateAuthUrl({
        scope: [
          "openid",
          "email",
          "profile",
          gmailScope,
          ...(calendar ? [calendarScope] : []),
        ],
        state,
        access_type: "offline",
        prompt: screen ? "select_account consent" : "consent",
        include_granted_scopes: true,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      }),
    );
  });
  app.get("/auth/callback", async (req, res) => {
    res.locals.authScreen = env.LOGIN_SUCCESS_URL ? "login" : null;
    res.locals.authError = "expired";
    if (!req.cookies.oauth || req.cookies.oauth !== req.query.state)
      throw fail(400, "Invalid OAuth state");
    const flow = JSON.parse(await redis.getdel("oauth-" + req.cookies.oauth));
    res.clearCookie("oauth", cookie);
    if (!flow)
      throw fail(400, "Consent expired or cancelled");
    res.locals.authScreen = flow.screen;
    res.locals.authError = req.query.error === "access_denied" ? "cancelled" : "failed";
    if (typeof req.query.code !== "string")
      throw fail(400, "Consent expired or cancelled");
    const c = client(),
      { tokens } = await c.getToken({
        code: req.query.code,
        codeVerifier: flow.verifier,
      });
    const profile = (
      await c.verifyIdToken({
        idToken: tokens.id_token,
        audience: env.GOOGLE_CLIENT_ID,
      })
    ).getPayload();
    if (
      !profile.email_verified ||
      !tokens.scope?.split(" ").includes(gmailScope)
    ) {
      res.locals.authError = "consent";
      throw fail(403, "Verified email and Gmail consent required");
    }
    let u = await User.findOne({ sub: profile.sub }).select("+credentials");
    if (flow.owner && String(u?._id) !== flow.owner) {
      res.locals.authError = "account";
      throw fail(403, "Choose the same Google account");
    }
    if (flow.screen === "settings" && !tokens.scope.split(" ").includes(calendarScope)) {
      res.locals.authError = "consent";
      throw fail(403, "Calendar consent required");
    }
    if (!tokens.refresh_token && u?.credentials)
      tokens.refresh_token = unseal(
        u.credentials,
        env.ENCRYPTION_KEY,
      ).refresh_token;
    if (!tokens.refresh_token) {
      res.locals.authError = "consent";
      throw fail(409, "Grant offline access and sign in again");
    }
    u = await User.findOneAndUpdate(
      { sub: profile.sub },
      {
        email: profile.email,
        connected: true,
        calendar: tokens.scope.split(" ").includes(calendarScope),
        credentials: seal(tokens, env.ENCRYPTION_KEY),
        $setOnInsert: { timezone: env.TIMEZONE },
      },
      { upsert: true, new: true },
    );
    await login(res, u);
    await queueSync(String(u._id)).catch(() => log.warn("Initial Gmail sync could not be queued"));
    res.redirect(flow.screen === "settings" ? new URL("/settings", env.ORIGIN).href
      : env.LOGIN_SUCCESS_URL || (flow.screen ? new URL("/inbox", env.ORIGIN).href : "/api/mail"));
  }, (error, _req, res, next) => {
    const { authScreen, authError } = res.locals;
    if (!authScreen) return next(error);
    const url = new URL("/" + authScreen, env.ORIGIN);
    url.searchParams.set("authError", authError);
    res.redirect(url.href);
  });
  app.post("/auth/demo", async (req, res) => {
    if (env.DEMO_MODE !== "true") throw fail(404, "Demo mode disabled");
    const u = await User.create({
      sub: "demo-" + nonce(),
      email: "demo@example.invalid",
      demo: true,
      timezone: env.TIMEZONE,
    });
    const body = "Please submit the assignment tomorrow at 5 PM.";
    await Mail.create({
      owner: u._id,
      id: "example",
      thread: "example",
      subject: "Assignment",
      from: "Tutor <demo@example.invalid>",
      labels: ["INBOX", "UNREAD"],
      body,
      hash: hash(body),
      received: new Date(),
      snippet: body,
      bodyVersion: mailBodyVersion,
      stage: "pending",
    });
    await login(res, u);
    res.json({ demo: true });
  });
  app.post("/auth/refresh", async (req, res) => {
    const token = nonce(),
      s = await Session.findOneAndUpdate(
        {
          token: hash(req.cookies.refresh || ""),
          expires: { $gt: new Date() },
        },
        { token: hash(token) },
        { new: true },
      );
    if (!s) throw fail(401, "Session expired");
    access(res, s);
    res.cookie("refresh", token, { ...cookie, expires: s.expires });
    res.sendStatus(204);
  });
  app.post("/auth/logout", async (req, res) => {
    await Session.deleteOne({ token: hash(req.cookies.refresh || "") });
    res
      .clearCookie("access", cookie)
      .clearCookie("refresh", cookie)
      .sendStatus(204);
  });
}
export async function disconnect(owner) {
  const u = await User.findById(owner).select("+credentials");
  if (u?.credentials) {
    const token = unseal(u.credentials, env.ENCRYPTION_KEY).refresh_token;
    try {
      await client().revokeToken(token);
    } catch (e) {
      if (e.response?.data?.error !== "invalid_token") throw e;
    }
  }
  await User.updateOne(
    { _id: owner },
    { $unset: { credentials: 1 }, connected: false, calendar: false },
  );
}
export async function erase(owner) {
  await disconnect(owner);
  await User.deleteOne({ _id: owner });
  for (const m of [Session, Mail, Item, Notice, Send])
    await m.deleteMany({ owner });
}
