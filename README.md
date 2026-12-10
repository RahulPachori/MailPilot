# MailPilot

MailPilot is a Gmail workspace for reading and managing email, pulling out deadlines and important updates, and asking Gemini questions about the last seven days of synced mail. It runs locally on Windows and includes a sample inbox you can try without connecting a Google account.

## What you can do

| Feature | What it does |
| --- | --- |
| Google sign-in | Creates or opens your MailPilot account using Google OAuth. Gmail access is requested at sign-in, and Calendar access can be connected separately in **Settings**. |
| Inbox and mail reader | Switch folders, filter by label or unread status, and search cached messages by subject, sender, or body. Open formatted emails, switch to plain text, view conversation history, and download attachments. The desktop workspace has resizable panes and an independently scrolling message list. |
| Gmail actions and drafts | Star, mark read or unread, label, archive, and move messages to Trash. Compose, reply, reply all, and forward with attachments. Save drafts to Gmail and review each message before sending. |
| On-demand email analysis | Click **Analyze with Gemini** on a synced message to see its specific highlights and supporting quotes above the email. Analysis can also extract tasks and reminders. **Draft reply with Gemini** puts a suggested response in the editor for review. |
| Key points | Shows up to 10 priority updates as bullets, with at most one per email. Each bullet links to the original message by its subject and shows when it arrived. |
| Reminders and follow-ups | Review deadlines and source quotes, edit or snooze reminders, and mark them complete. Timed reminders can be added to Google Calendar. The **Follow-ups** view lists analyzed emails that may need a reply. |
| Mailbox chat | Ask about updates, compare information across messages, or ask a follow-up such as “Did the venue change?” Answers cite the original emails with clickable links and supporting quotes. |
| Notifications and settings | View reminder alerts and daily briefings. Set the timezone used to interpret deadlines, check sync and AI status, and manage the Google account connection. |

## How it works

1. **Sync the mailbox.** After Google sign-in, the backend uses the Gmail API to fetch messages and track changes. MongoDB holds a rolling cache of today and the previous six calendar days in the account’s timezone. Expired cached messages and their search data are removed. Gmail retains the original messages. The reader displays sanitized email HTML when available and loads external images when you choose to enable them.
2. **Analyze a specific email.** Opening or syncing email does not trigger Gemini analysis. Clicking **Analyze with Gemini** starts a job for the selected message. The worker sends its cleaned text and metadata to Gemini, validates supporting quotes against the source, and saves the extracted highlights and reminders. The reader shows highlights after the requested analysis completes.
3. **Ask across the week.** Starting a chat sends the question and a JSON snapshot of eligible cached email to Gemini. The snapshot includes full cleaned bodies, sender and recipient details, subjects, received timestamps, labels, and thread IDs. Follow-ups reuse Gemini’s conversation context while the snapshot stays the same. Mail changes or a new retention day refresh the snapshot. The backend checks cited message IDs and quotes before displaying the answer. If the snapshot exceeds Gemini’s context limit, chat can fall back to relevant excerpts selected by the local index and labels the result accordingly.
4. **Act on the result.** Open a source email, review an AI-drafted reply, or manage a reminder. Dates and times come from the email where stated. Reminders with a confirmed date and time can become Calendar events after you connect Calendar.

Gemini requests start from an action you take. Attachments are excluded from AI requests, and chat withholds the bodies and identifying subject lines of detected verification emails. Gemini stores conversation context for follow-ups, so use the sample inbox if you want to try the interface without sending mailbox content to Google.

## Tech stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, Vite, React Router, TanStack Query, Zustand, CSS with Tailwind tooling |
| Backend | Node.js 24+, Express, Zod, Socket.IO, node-cron |
| Data and jobs | MongoDB with Mongoose. The default Windows setup uses Node’s built-in SQLite for job queues and coordination. Redis and BullMQ are supported for separate workers. |
| Google services | Google OAuth 2.0, Gmail API, optional Google Calendar API |
| AI and retrieval | Gemini API for analysis, reply drafts, and conversation. The local search index supports keyword retrieval and semantic ranking through Ollama with `all-minilm` when available. |
| Email and dates | Mailparser and sanitize-html for message parsing and rendering, Nodemailer for outgoing MIME, Luxon and chrono-node for dates and deadlines |
| Verification | Vitest and Node’s built-in test runner for the backend, Vite production build for the frontend |

## Run locally

### Try the sample inbox

1. Install Node.js 24 LTS and npm.
2. Run [`frontend/Start-Frontend.cmd`](frontend/Start-Frontend.cmd). It installs dependencies on the first run and starts Vite.
3. Open [the sample inbox](http://localhost:5173/inbox?demo=1). Try analyzing **Portfolio review deadline**, then open **Chat** and ask “When is my portfolio due?” Select **Start chat** for the first question.

The sample runs in the browser with synthetic mail. It requires only the frontend.

### Connect your Gmail account

1. Have a running MongoDB instance or a MongoDB Atlas connection string ready.
2. In a Google Cloud project, enable the Gmail API and create a **Web application** OAuth client. Set its authorized redirect URI to `http://localhost:4000/auth/callback`. Add your Google account as a test user if the OAuth app is in testing. Enable the Calendar API if you plan to use Calendar.
3. From the project root, generate the backend environment file with the setup script:

   ```powershell
   cd backend
   npm.cmd run setup
   ```

   Run setup once for a new checkout. It creates `backend/.env` from the [template](backend/.env.example) and generates the session and encryption secrets. Set these values in the generated file:

   ```dotenv
   QUEUE_MODE=local
   MONGO_URI=mongodb://127.0.0.1:27017/mailpilot
   PORT=4000
   ORIGIN=http://localhost:5173
   CALLBACK=http://localhost:4000/auth/callback
   LOGIN_SUCCESS_URL=http://localhost:5173/inbox
   DEMO_MODE=false
   GOOGLE_CLIENT_ID=
   GOOGLE_CLIENT_SECRET=
   AI_PROVIDER=gemini
   GEMINI_API_KEY=
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```

   Use your MongoDB URI, Google OAuth credentials, and Gemini API key. Keep the generated `JWT_SECRET` and `ENCRYPTION_KEY` in the file. The Gmail features work with Google OAuth and MongoDB. Gemini features require the Gemini key.

4. Run [`backend/Start-MailPilot.cmd`](backend/Start-MailPilot.cmd) and leave it open. Check [backend health](http://localhost:4000/health), then start [`frontend/Start-Frontend.cmd`](frontend/Start-Frontend.cmd) in a separate window.
5. Open [MailPilot sign-in](http://localhost:5173/login), choose **Continue with Google**, and grant Gmail access. Check **Settings** for sync and Gemini status. Use **Sync now** to request a refresh and **Connect Calendar** to enable calendar events.

### Verify the project

Run these commands from the repository root:

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix backend test
npm.cmd --prefix backend run test:core
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
```

## Repository layout

- [`frontend/src/`](frontend/src/) contains the inbox, reader, composer, account screens, and mailbox panels.
- [`backend/src/`](backend/src/) contains the HTTP API, OAuth, Gmail sync, AI jobs, and the reminder scheduler.
- [`backend/tests/`](backend/tests/) covers mail parsing, sync, authentication, Gemini, and chat behavior.
- [`backend/.env.example`](backend/.env.example) lists the server configuration options.
