# MailPilot for Windows

1. Install Node.js 24 LTS with npm. Extract the ZIP completely.
2. Have your MongoDB connection string ready. For Atlas Free, create a database user, allow your current IP, then copy the Drivers URI and add the database name mailpilot. If MongoDB Community is already running locally, the supplied URI works as is.
3. Double-click Start-MailPilot.cmd. On first launch it installs packages, generates private secrets and opens .env in Notepad. Paste the database connection string into MONGO_URI, save and close Notepad. Keep QUEUE_MODE=local. The default DEMO_MODE=true enables the synthetic installation check.
4. Keep the launcher open. Once it prints MailPilot API ready, visit http://localhost:4000/health. For a full demo, open PowerShell in this folder and run npm.cmd run demo. Look for PASS.
5. For real mail, edit .env, set DEMO_MODE=false and enter your Google OAuth web client ID and secret. Register http://localhost:4000/auth/callback and add your Gmail address as a test user. Restart the launcher, then open http://localhost:4000/auth/google. For local AI install Ollama and pull qwen2.5:1.5b and nomic-embed-text. The detailed Google and Ollama steps are in docs/REDIS-EDITION.md sections 4 and 5.
6. For later runs, double-click the same launcher. Stop it with Ctrl+C.

Local mode runs the API and both job queues in one Node process. Node's built-in SQLite saves pending jobs and OAuth state inside mailpilot-jobs.sqlite in this folder. The SQLite experimental warning on some Node 24 versions is informational. Keep this file private along with .env. Run one launcher per project folder. MongoDB still stores accounts, messages and reminders. Optional Redis mode retains the original distributed worker architecture; set QUEUE_MODE=redis and follow docs/REDIS-EDITION.md. Its Redis instructions apply only to that mode.

Moving from the previous ZIP? Stop the old API and worker first. To keep the same database and encryption keys, copy your old .env into this new folder and add QUEUE_MODE=local. Existing Redis jobs are not migrated; let them finish first.
