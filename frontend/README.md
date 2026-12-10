# MailPilot frontend

## Part 1

The inbox supports Inbox and All Mail, keyword search, cursor pagination, and direct links to individual messages. The right panel has mailbox-wide **Key points**, **Reminders**, and **Chat** tabs. Opening an email leaves the selected tab in place.

### Try the sample inbox

1. Open `Start-Frontend.cmd`. The first run installs the frontend dependencies.
2. Open [the sample inbox](http://localhost:5173/inbox?demo=1).
3. Open **Portfolio review deadline**, choose **Analyze with Gemini**, then choose **Run sample**. After the job completes, open **Key points** or **Reminders** in the right panel.
4. Choose **Go to mail** on a card, or open **Chat** and ask “When is my portfolio due?” Choose **Ask mailbox** and then **Send question** to see the sample answer and source.

The sample uses browser-session data and runs with the frontend alone.

### Try your Gmail inbox

Set `GEMINI_API_KEY` in `backend/.env` using a Gemini API key from Google AI Studio. The default model is `gemini-3.5-flash-lite`. Use an unbilled Google project for free-tier use. Google’s unpaid terms advise against submitting sensitive, confidential, or personal information, so use synthetic mail to test cloud features.

1. Start or restart the backend with `../backend/Start-MailPilot.cmd`.
2. With the frontend launcher running, open [Sign in](http://localhost:5173/login) or [Create an account](http://localhost:5173/signup), then choose **Continue with Google**. On first use, granting Gmail access creates your account. Returning with the same Google account opens your existing inbox. An active session opens the inbox directly.
3. Open a synced message, choose **Analyze with Gemini**, and confirm the request. Try a message with an explicit deadline to check reminder extraction.

The backend environment should have `ORIGIN=http://localhost:5173` and `LOGIN_SUCCESS_URL=http://localhost:5173/inbox`. Keep the registered Google callback at `http://localhost:4000/auth/callback`.

## Part 2

The mail reader supports standard mailbox actions, attachment downloads, conversation history, and reply, reply all, and forward. The composer supports attachment uploads and Gmail drafts. Draft edits use plain text. Review and confirm every send.

To test without Gmail, use the sample inbox, open **Portfolio review deadline**, and choose **Draft reply with Gemini** then **Generate sample**. Open the reply editor, choose **Save draft**, reopen it from **Drafts**, and try **Send** then **Confirm send**. The sample uses simulated delivery.

## AI and productivity

Analyze a sample email and open **Key points**, **Follow-ups**, or **Reminders**. The source links reopen the original email. Use **Reminders** to create or edit an item, snooze an alert, complete or reopen an item, or add a timed item to Calendar. The sample inbox simulates Gemini, Gmail, and Calendar.

In the live inbox, use **Settings** to check Gemini and worker status, see sync and analysis coverage, change the timezone used to interpret deadlines, and connect Google Calendar. Use **Notifications** for persisted alerts and briefings. Gemini analysis and suggested replies require a cached message and explicit consent. The inbox uses keyword search.

MailPilot syncs a rolling seven-calendar-day cache in your configured timezone. Expired bodies and their embeddings are removed from MongoDB. The background worker starts Ollama when installed and downloads the small `all-minilm` embedding model on first use. Lookups combine local semantic and keyword ranking as embeddings become available. Chat then sends one compact set of evidence to Gemini after confirmation. Daily overviews use a local digest of all matching bodies, and the app shows linked local findings if Gemini is unavailable. Attachments and verification emails are excluded from cloud chat.

Chat understands several kinds of requests. Try “How many unread emails did I receive yesterday?”, “Show me the latest email from nina@example.test”, or “What did they ask me to include?” Counts, lists, and existence checks use the local index. Follow-ups can reuse the previous date range or sender. The result shows the date range and filters it used.

The mail reader displays formatted email when available, with a plain-text view and local date and time. External images load only when you choose **Load external images**. On desktop, the message list scrolls independently of the reader. Reminders highlight the deadline and put supporting quotes under **Source quote**.
