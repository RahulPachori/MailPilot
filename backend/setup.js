import fs from "node:fs";
import { randomBytes } from "node:crypto";
const template = fs.readFileSync(".env.example", "utf8");
fs.writeFileSync(
  ".env",
  template
    .replace(/^JWT_SECRET=$/m, "JWT_SECRET=" + randomBytes(48).toString("hex"))
    .replace(
      /^ENCRYPTION_KEY=$/m,
      "ENCRYPTION_KEY=" + randomBytes(32).toString("hex"),
    ),
  { flag: "wx", mode: 0o600 },
);
console.log("Created .env. Keep it private and back up the encryption key.");
