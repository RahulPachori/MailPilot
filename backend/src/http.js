import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { fail } from "./core.js";
export function base(origin, callback) {
  const app = express();
  app.use(
    helmet(),
    cors({ origin, credentials: true }),
    cookieParser(),
    rateLimit({
      windowMs: 60000,
      limit: 240,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );
  app.use(
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        (!["1"].includes(req.get("X-MailPilot")) ||
          (req.get("Origin") &&
            ![origin, new URL(callback).origin].includes(req.get("Origin"))))
      )
        return next(
          fail(403, "Send X-MailPilot: 1 from the configured origin"),
        );
      next();
    },
    express.json({ limit: "8mb" }),
  );
  app.get("/health", (req, res) =>
    res.json({ service: "MailPilot", status: "up" }),
  );
  return app;
}
export function errors(err, req, res, _next) {
  if (err.name === "ZodError")
    return res.status(422).json({
      error: "Invalid input",
      fields: err.issues.map((i) => i.path.join(".")),
    });
  const code = err.status || err.response?.status;
  res
    .status(
      Number.isInteger(code) && code >= 400 && code < 600
        ? code
        : err.name === "CastError"
          ? 400
          : 500,
    )
    .json({
      error: err.public ? err.message : "Request failed",
      code: err.name === "CastError" ? "invalid_id" : undefined,
    });
}
