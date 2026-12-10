# MailPilot AI backend

An Express API and a separate BullMQ worker for Gmail, reminders and local AI. Start with the synthetic inbox to check your installation. Sign into Google only when you want to test your own mail.

## 1. Downloads for Windows

| Component | What to do |
|---|---|
| Node.js | Install the **24.x LTS Windows x64 MSI** from https://nodejs.org/en/download. Accept the npm and PATH options. Open a new PowerShell window. Check with `node -v` and `npm -v`. |
| MongoDB | On an 8 GB laptop, choose an **Atlas Free cluster** at https://www.mongodb.com/atlas. Add a database user with read/write access to the mailpilot database, allow your current IP and copy the Drivers connection string. Alternatively install MongoDB Community locally as a Windows service and keep the supplied local URI. Atlas stores cached private mail in your cluster. |
| Redis | Use Redis 7 or newer under WSL Ubuntu. Instructions below. A dedicated compatible Redis Cloud free database is an alternative. |
| Ollama | For real AI install Ollama for Windows from https://ollama.com/download/windows. Skip it for the synthetic demonstration. |
| Google account | Needed for real Gmail. Create a free development project and OAuth client as described below. |
| Postman | Optional. PowerShell and your browser are enough. Git, Python, CUDA and Docker are unnecessary for local setup. |

In **administrator PowerShell**, install Ubuntu if WSL is new to your laptop.

```powershell
wsl --install -d Ubuntu
```

Restart Windows if prompted. Open Ubuntu and set its Linux username and password. In the Ubuntu terminal run:

```bash
sudo apt update
sudo apt install redis-server
sudo service redis-server start
redis-server --version
redis-cli ping
redis-cli CONFIG GET maxmemory-policy
```

Expect Redis 7+ (minimum supported here 6.2), PONG and noeviction. For a dedicated local server, change the policy if needed with `redis-cli CONFIG SET maxmemory-policy noeviction` and persist it with `redis-cli CONFIG REWRITE`. Leave Redis bound to loopback. After restarting Windows, start the service again. To use a managed free Redis database, set REDIS_URL to its supplied connection URI (rediss:// for TLS), select noeviction and run the compatibility check below. Providers can limit memory, commands, TLS and concurrent connections. A successful ping alone is insufficient.

## 2. Extract, install and configure

Extract the entire ZIP. Open the **MailPilot** folder containing package.json in File Explorer. Type **powershell** in its address bar and press Enter. Run these individually:

```powershell
npm.cmd ci
npm.cmd run setup
notepad .env
```

The setup command creates JWT and AES keys and refuses to overwrite an existing .env. Keep this file private. Changing the encryption key makes existing Google credentials unreadable.

For a first test set **DEMO_MODE=true**. If using Atlas, replace MONGO_URI with your own URI, including your database name, for example `mongodb+srv://<username>:<password>@<atlas-host>/mailpilot`. URL-encode special characters in the password. Save the file. Local Redis and MongoDB Community use the existing defaults. The synthetic demo needs MongoDB and Redis but no Google credentials or models.

## 3. Verify the backend before connecting Gmail

In the same PowerShell window:

```powershell
npm.cmd run test:core
npm.cmd test
npm.cmd run check:redis
npm.cmd start
```

Keep that window open. Open a second PowerShell window in the same MailPilot folder and run:

```powershell
npm.cmd run worker
```

Open a third PowerShell window in the same folder:

```powershell
Invoke-RestMethod http://localhost:4000/health
npm.cmd run demo
```

The demo creates a disposable synthetic account, reads its inbox, queues a deterministic analysis, polls the result, verifies a source-linked deadline, marks it completed and deletes the synthetic account. A PASS line confirms the two processes worked together. /health alone verifies the HTTP listener. Disable DEMO_MODE and restart both processes before using your real account.

## 4. Enable Google login and Gmail

1. Open https://console.cloud.google.com/ and create or select a development project. Open **APIs & Services → Library**, enable **Gmail API**. Enable **Google Calendar API** only if using Calendar.
2. In **Google Auth Platform**, configure Branding (app name and contact email), Audience (External / Testing for personal Gmail) and add your own Gmail address under **Test users**.
3. In Data Access configure openid, email, profile and https://www.googleapis.com/auth/gmail.modify. For optional Calendar add https://www.googleapis.com/auth/calendar.events. Calendar permission is requested separately at runtime.
4. Create a **Web application** OAuth client under Clients. Add the exact authorized redirect URI **http://localhost:4000/auth/callback**. Copy its client ID and secret into GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env. Restart the API and worker.
5. Open **http://localhost:4000/auth/google** in your browser and select your test account. After consent the API sets HTTP-only cookies and opens the backend inbox as JSON. When adding the frontend, set LOGIN_SUCCESS_URL=http://localhost:5173/inbox. In the **same browser**, open **http://localhost:4000/api/me**, then **http://localhost:4000/api/mail** and **http://localhost:4000/api/status**. Refresh after the worker has processed the first batch. Use localhost consistently.
6. To enable Calendar for that account, visit **http://localhost:4000/auth/google?calendar=1** while signed in, then choose the same Google account.
7. For a quick write test, open the browser console while viewing /api/me. Run `await fetch('/api/sync',{method:'POST',headers:{'X-MailPilot':'1'}}).then(r=>r.status)`. Expect 202. A 401 after 15 minutes means call POST /auth/refresh with the same header; then retry the read. The refresh session expires after 30 days.

Gmail has per-user/project quotas. Testing-mode Google refresh credentials for these scopes typically expire after seven days. To reconnect, use /auth/google again. Public release of restricted Gmail scopes has additional verification obligations. Local development uses polling and does not require Pub/Sub or paid hosting. Select only explicitly free database plans. Atlas Free has shared compute, connection, transfer and 512 MB storage limits. Monitor usage in Atlas. CACHE_LIMIT limits message count, not total bytes of all collections.

## 5. Enable local AI

Start Ollama from the Windows Start menu. In a new PowerShell window:

```powershell
ollama pull qwen2.5:1.5b
ollama pull nomic-embed-text
ollama list
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

Use the 1.5B model first on your laptop. Both model downloads require disk space and internet. Inference runs locally. For an optional larger model, pull qwen2.5:3b and change OLLAMA_CHAT_MODEL in .env, then restart both processes. No API key is required. For a small test, sign in, open /api/ai/health, then call POST /api/ai/analyze with a cached Gmail message ID. Poll /api/jobs/{jobId}. Inspect /api/reminders and /api/insights. Follow each source value to /api/mail/{source}. Failed analyses can be retried manually. Gmail routes remain usable with Ollama shut down.

## 6. Test compose safely

Create a Gmail draft addressed to yourself using POST /api/drafts. Verify it in Gmail Drafts before testing send. Sending requires confirm=true and an Idempotency-Key UUID. If the request returns an unknown outcome, inspect Gmail Sent before starting another send. The worker never sends email. See docs/API.md for complete request examples and the Postman folder for importable requests.

## Common problems

| Symptom | Check |
|---|---|
| npm.ps1 is blocked | Use npm.cmd as in the examples. |
| ECONNREFUSED on port 6379 | Start Redis in Ubuntu; confirm REDIS_URL and npm run check:redis. |
| MongoDB selection timeout | Check Atlas IP allowlist, database username/password and URI. For local mode start the MongoDB Windows service. |
| redirect_uri_mismatch or access_denied | Match the callback URI exactly; add your Gmail address as a test user and grant the Gmail scope. |
| Inbox empty or AI job waiting | Keep npm run worker open; inspect /api/status and /api/ai/health. |
| POST returns 403 | Include X-MailPilot: 1. Browser clients must use ORIGIN and credentials: 'include'. |
| Slow AI or memory pressure | Keep 1.5B and 2048 context. Pause background analysis with PATCH /api/settings. Interactive jobs take priority when current inference finishes. |
| A notification appears twice in a UI | Upsert frontend state using its key; GET /api/notifications is authoritative. |

See docs/IMPLEMENTATION_STATUS.md for verification boundaries and docs/ARCHITECTURE.md for data flow.
