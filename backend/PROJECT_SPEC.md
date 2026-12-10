# MAILPILOT AI — COMPLETE PROJECT DEVELOPMENT SPECIFICATION

## 1. ROLE AND PRIMARY INSTRUCTIONS

Act as a senior full-stack software engineer, backend architect, AI engineer, UI/UX developer and software testing engineer.

Build a complete, functional, maintainable, technically impressive full-stack application named **MailPilot AI**.

This project is intended to be a strong software engineering portfolio project that demonstrates:

- Full-stack MERN development.
- REST API design.
- Third-party API integration.
- Google OAuth authentication.
- Asynchronous background processing.
- Distributed job queues.
- Database schema design and indexing.
- Real-time communication.
- Generative AI integration.
- Retrieval Augmented Generation (RAG).
- Semantic search.
- Structured information extraction.
- Email synchronization.
- Security and authorization.
- Automated testing.
- Responsive frontend development.

Do not build a basic Gmail clone with a chatbot attached. Build an intelligent email productivity platform with a properly designed AI processing pipeline.

Before writing code:

1. Read this entire specification.
2. Inspect the existing workspace and files.
3. Plan the entire system architecture.
4. Identify dependencies between modules.
5. Finalize database schemas and API contracts.
6. Create an implementation roadmap.
7. Identify security risks and external service limitations.
8. Begin actual implementation.

Do not stop after explaining the architecture, creating folders or generating boilerplate.

Write actual working code directly inside the workspace.

Build the complete backend first, run all available tests, fix discovered issues and document the backend. Only then proceed to the frontend.

If implementation cannot be completed within a single execution, maintain a detailed implementation status file so development can resume without losing context.

---

# 2. PROJECT DESCRIPTION

MailPilot AI is an AI-powered email management and productivity application.

Users authenticate using their Google accounts. The same authenticated Google account must be used for accessing Gmail.

The application retrieves emails through the official Gmail API, synchronizes messages with the local application database, analyzes relevant emails using a local AI model and converts unstructured email content into structured, useful information.

The application must automatically identify:

- Important deadlines.
- Interview schedules.
- Meetings.
- Assignment submission dates.
- Application deadlines.
- Payment due dates.
- Registration deadlines.
- Upcoming events.
- Tasks requiring user action.
- Important instructions.
- Important announcements.
- Emails requiring replies.
- Changes to previously communicated deadlines.
- Cancelled events.
- Relevant information distributed across multiple emails.

The user must be able to access all standard email functionality alongside an intelligent assistant.

Every AI-generated reminder, insight and factual mailbox answer must be traceable to its original source email.

Clicking a reminder or insight must open the corresponding email inside the application.

---

# 3. NON-NEGOTIABLE REQUIREMENTS

## 3.1 Zero-cost development

The entire project must be runnable and testable locally without purchasing any software, subscription, API credits or hosting service.

Use open-source technologies, local services and available permanent free tiers.

Do not require:

- OpenAI API.
- Paid Gemini API.
- Anthropic API.
- Paid embedding services.
- Paid vector databases.
- Paid Redis subscriptions.
- Paid MongoDB clusters.
- Paid backend hosting.
- Paid frontend hosting.
- Credit card verification for application development.
- Paid Google Cloud Pub/Sub infrastructure.
- Paid email delivery services.
- Paid authentication services.

Never automatically upgrade a service to a paid plan or fall back to a paid AI provider.

Public deployment is optional. Local development must support the complete core feature set.

Document all free-tier restrictions.

## 3.2 Hardware constraints

The development machine has:

- Windows operating system.
- 8 GB RAM.
- Integrated GPU.
- No dedicated graphics card.

Optimize the application for limited memory and CPU resources.

Do not require GPU acceleration.

Use lightweight local models.

Prevent multiple simultaneous AI inference requests.

The application must remain responsive during background email processing.

Gmail functionality must continue working even when the AI engine is unavailable.

## 3.3 Technology restrictions

Do not use:

- Redux.
- Redux Toolkit.
- Docker.
- Kubernetes.
- Python backend services.
- Unnecessary microservices.
- Firebase as the primary database.
- Paid vector search providers.
- Browser automation for Gmail extraction.
- Gmail web scraping.
- Unnecessary AI orchestration frameworks.

Use JavaScript with ES modules.

Prefer simple, understandable and maintainable implementations.

Do not introduce LangChain or another large AI framework unless a concrete technical requirement justifies it. Direct Ollama integration is preferred.

## 3.4 Code quality

Do not use incomplete placeholder implementations for required features.

Do not silently substitute fake data for real functionality.

Synthetic demo data must be available only through an explicitly enabled demo mode.

Do not hardcode credentials.

Do not expose OAuth credentials or refresh tokens to the frontend.

Do not claim that an external integration has been successfully tested unless it has actually been tested.

Document all assumptions and significant architectural decisions.

---

# 4. FINAL TECHNOLOGY STACK

## Frontend

- React.js.
- Vite.
- JavaScript.
- Tailwind CSS.
- Shadcn UI.
- Zustand.
- TanStack Query.
- React Router.
- Axios or a consistent Fetch API wrapper.
- Lucide React.
- React Hook Form.
- Zod.
- Recharts.
- DOMPurify.
- Socket.IO Client.

## Backend

- Node.js, using a supported LTS release.
- Express.js.
- JavaScript ES modules.
- Mongoose.
- Google APIs Node.js SDK.
- JWT.
- Cookie Parser.
- Helmet.
- CORS.
- Express Rate Limit.
- Zod.
- Mailparser.
- Node.js Crypto.
- Chrono-node or another suitable deterministic date parser.
- Node-cron.
- Socket.IO.
- Pino or another lightweight structured logging library.
- A maintained PDF text extraction library.

## Database

- MongoDB Atlas M0 free cluster.
- Mongoose ODM.
- MongoDB Atlas Vector Search if supported by the selected free cluster.
- Local cosine similarity fallback for semantic retrieval.

Do not require a local MongoDB server.

Support local MongoDB optionally through configuration.

## Background processing

- Redis.
- ioredis.
- BullMQ.

Support:

- A compatible Redis Cloud free instance.
- Redis running through WSL.
- A compatible free Windows development Redis server.

Verify Redis compatibility with BullMQ, including required commands, connection behavior and memory eviction settings.

Do not require Docker.

## AI

- Ollama running locally.
- Qwen 2.5 1.5B as the default generation model.
- Qwen 2.5 3B as an optional configurable upgrade.
- Nomic Embed Text for embeddings.
- Structured JSON generation.
- Runtime schema validation.
- Retrieval Augmented Generation.
- Hybrid keyword and vector search.

Use direct Ollama HTTP API integration or the official supported JavaScript client.

Do not send private Gmail content to external AI providers.

## Google integrations

- Google OAuth 2.0.
- Gmail API.
- Gmail History API.
- Google Calendar API.

Use periodic incremental polling rather than mandatory Google Cloud Pub/Sub.

## Testing and development

- Vitest.
- Supertest.
- Mock external service providers.
- React Testing Library.
- Playwright for important end-to-end flows where practical.
- ESLint.
- Prettier.
- Git.
- GitHub Actions.
- OpenAPI documentation.
- Postman collection.

Verify library versions and compatibility before installing dependencies. Use lockfiles for reproducible installations.

---

# 5. SYSTEM ARCHITECTURE

Use a modular monolithic backend with an independently executable background worker.

Do not create multiple unnecessary backend microservices.

Architecture:

React frontend
    |
    | REST API + Socket.IO
    |
Express API server
    |
    |-- Authentication module
    |-- Gmail module
    |-- Email synchronization module
    |-- Reminder module
    |-- Insights module
    |-- AI module
    |-- Draft module
    |-- Semantic search module
    |-- RAG module
    |-- Follow-up module
    |-- Calendar module
    |-- Attachment module
    |-- Notification module
    |-- Analytics module
    |
    |-- MongoDB Atlas
    |-- Redis
    |-- Gmail API
    |-- Google Calendar API
    |
BullMQ job queues
    |
Background worker
    |
    |-- Email synchronization
    |-- Email preprocessing
    |-- AI extraction
    |-- Embedding generation
    |-- Reminder reconciliation
    |-- Notification scheduling
    |-- Daily briefing generation
    |
Ollama local AI server

The API server must remain responsive while AI processing takes place.

The background worker must be runnable as a separate Node.js process.

Use Redis-backed coordination for communication between the API server and worker.

Do not assume that a Socket.IO instance created inside the API process can be accessed directly by a separate worker process.

Use Redis Pub/Sub or a compatible Socket.IO Redis emitter/adapter architecture to propagate worker-generated events.

MongoDB is the durable source of truth.

Redis is used for queues, distributed locks, temporary state and appropriate caching.

Gmail is the authoritative source for actual email messages, Gmail labels and Gmail drafts.

---

# 6. PROJECT FOLDER STRUCTURE

Use an organized npm workspace or an equivalent monorepo structure.

Suggested structure:

```text
MailPilot-AI/
├── client/
│   ├── src/
│   │   ├── api/
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── layout/
│   │   │   ├── mail/
│   │   │   ├── assistant/
│   │   │   ├── reminders/
│   │   │   ├── insights/
│   │   │   ├── compose/
│   │   │   ├── calendar/
│   │   │   ├── analytics/
│   │   │   └── ui/
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   ├── emails/
│   │   │   ├── reminders/
│   │   │   ├── insights/
│   │   │   ├── drafts/
│   │   │   ├── aiChat/
│   │   │   ├── followUps/
│   │   │   ├── notifications/
│   │   │   └── settings/
│   │   ├── hooks/
│   │   ├── layouts/
│   │   ├── pages/
│   │   ├── routes/
│   │   ├── stores/
│   │   ├── utils/
│   │   ├── constants/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── tests/
│   ├── public/
│   ├── .env.example
│   └── package.json
│
├── server/
│   ├── src/
│   │   ├── config/
│   │   │   ├── env.js
│   │   │   ├── database.js
│   │   │   ├── redis.js
│   │   │   └── google.js
│   │   ├── controllers/
│   │   ├── models/
│   │   ├── repositories/
│   │   ├── routes/
│   │   ├── middleware/
│   │   ├── services/
│   │   │   ├── auth.service.js
│   │   │   ├── token.service.js
│   │   │   ├── gmail.service.js
│   │   │   ├── sync.service.js
│   │   │   ├── mailParser.service.js
│   │   │   ├── reminder.service.js
│   │   │   ├── insight.service.js
│   │   │   ├── reconciliation.service.js
│   │   │   ├── draft.service.js
│   │   │   ├── followUp.service.js
│   │   │   ├── calendar.service.js
│   │   │   ├── attachment.service.js
│   │   │   ├── notification.service.js
│   │   │   └── analytics.service.js
│   │   ├── ai/
│   │   │   ├── providers/
│   │   │   │   ├── ollama.provider.js
│   │   │   │   └── mock.provider.js
│   │   │   ├── prompts/
│   │   │   ├── schemas/
│   │   │   ├── extraction.service.js
│   │   │   ├── classification.service.js
│   │   │   ├── summarization.service.js
│   │   │   ├── reply.service.js
│   │   │   ├── embeddings.service.js
│   │   │   ├── rag.service.js
│   │   │   ├── retrieval.service.js
│   │   │   └── evidenceValidator.js
│   │   ├── queues/
│   │   ├── workers/
│   │   ├── schedulers/
│   │   ├── sockets/
│   │   ├── validators/
│   │   ├── constants/
│   │   ├── utils/
│   │   ├── demo/
│   │   ├── app.js
│   │   ├── server.js
│   │   └── worker.js
│   ├── scripts/
│   ├── tests/
│   │   ├── unit/
│   │   ├── integration/
│   │   └── fixtures/
│   ├── .env.example
│   └── package.json
│
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── API.md
│   ├── GOOGLE_SETUP.md
│   ├── OLLAMA_SETUP.md
│   ├── REDIS_SETUP.md
│   ├── AI_PIPELINE.md
│   ├── SECURITY.md
│   ├── TESTING.md
│   ├── IMPLEMENTATION_STATUS.md
│   └── DECISIONS.md
│
├── postman/
│   ├── MailPilot.postman_collection.json
│   └── Local.postman_environment.json
├── .github/
│   └── workflows/
├── .gitignore
├── package.json
├── package-lock.json
├── README.md
└── PROJECT_SPEC.md
```

The structure may be adjusted when justified, but preserve clear separation of concerns.

Avoid unnecessary abstraction layers that only forward calls without adding value.

---

# 7. GOOGLE AUTHENTICATION

## 7.1 Login flow

Implement Google OAuth 2.0 authorization code flow.

Requirements:

1. User clicks Continue with Google.
2. Backend initiates the authorization flow.
3. Generate and validate OAuth state.
4. Use PKCE where supported by the chosen flow.
5. Google returns an authorization code.
6. Backend exchanges the authorization code for tokens.
7. Verify the user's Google identity.
8. Obtain the stable Google subject identifier and email address.
9. Create or update the corresponding user record.
10. Encrypt and securely store Google refresh credentials.
11. Create an application session.
12. Redirect the user to the frontend inbox.
13. Start initial Gmail synchronization asynchronously after required consent.

The Google account used for authentication must be the same account used for Gmail access.

For the initial version, support one Google account per user.

Use the verified Google subject identifier for account identity rather than relying solely on an email address.

## 7.2 Google permissions

Use the minimum OAuth scopes required for enabled functionality.

Authentication scopes:

- openid
- email
- profile

Gmail scopes:

- gmail.modify, when full supported mailbox operations are enabled.

Use narrower scopes where a feature does not need broader access.

Google Calendar authorization must be optional and requested only when the user enables Calendar integration.

Do not request full Google account access unnecessarily.

Document how to configure OAuth consent and add test users.

Handle testing-mode refresh token expiration and revoked permissions.

## 7.3 Application authentication

Use JWT access tokens stored in secure HTTP-only cookies.

Use short-lived access tokens and securely managed renewable application sessions.

Store hashed application refresh tokens or an equivalent revocable session identifier.

Implement:

- Login.
- Logout.
- Session refresh.
- Current user endpoint.
- Session expiration.
- Gmail connection status.
- Google reauthorization.
- Account disconnection.
- Account deletion.

Protect cookie-authenticated state-changing requests against CSRF.

Configure CORS using explicit allowed origins.

Use appropriate secure cookie settings in development and production.

Never store Google OAuth access or refresh tokens in browser localStorage.

## 7.4 Google token management

Create a centralized Google token service.

It must:

- Refresh expired Google access tokens.
- Preserve existing refresh tokens when Google does not return a replacement.
- Detect invalid_grant and revoked authorization.
- Mark disconnected accounts appropriately.
- Prevent concurrent duplicate token refresh operations.
- Never log raw token values.

Encrypt persisted Google credentials using AES-256-GCM with random IVs and authenticated encryption.

Keep the encryption key outside the database.

---

# 8. COMPLETE EMAIL CLIENT FEATURES

## 8.1 Mail folders

Implement:

- Inbox.
- All Mail.
- Sent.
- Drafts.
- Starred.
- Important.
- Archive.
- Spam.
- Trash.
- Gmail labels.
- Local AI categories.

Map folder behavior correctly to Gmail labels.

Archive is not necessarily a dedicated Gmail label. Implement archive behavior by removing the INBOX label where applicable.

Keep AI-generated categories separate from Gmail labels unless the user explicitly enables synchronization.

## 8.2 Email listing

Each email item must include:

- Sender name.
- Sender email.
- Subject.
- Snippet.
- Received date and time.
- Read or unread state.
- Starred state.
- Important state.
- Attachment indicator.
- AI category.
- AI priority.
- Thread information.

Support:

- Cursor-based pagination or another stable pagination strategy.
- Infinite scrolling where appropriate.
- Read/unread filters.
- Important email filters.
- Category filters.
- Sorting by date.
- Search.
- Refresh.
- Loading skeletons.
- Empty states.
- Error states.

Never load all emails into browser memory at once.

## 8.3 Email detail

When an email is opened, display:

- Subject.
- Sender information.
- Recipients.
- CC information where available.
- Received date.
- Sanitized HTML or plain-text body.
- Attachments.
- Conversation history.
- AI summary.
- Extracted reminders.
- Extracted insights.
- Reply.
- Reply all.
- Forward.
- AI-generated reply.

Implement thread-based conversation rendering.

Remote tracking images should be blocked by default or loaded only after appropriate user action.

Sanitize HTML. Never directly render untrusted email HTML without protection.

## 8.4 Compose and email actions

Implement:

- Compose.
- Send.
- Reply.
- Reply all.
- Forward.
- Save draft.
- Update draft.
- Delete draft.
- Attach files.
- Archive.
- Trash.
- Restore from trash.
- Mark as read.
- Mark as unread.
- Star and unstar.
- Apply and remove labels.

Use actual Gmail API operations.

Maintain correct RFC-compatible message encoding.

For replies, use the appropriate thread ID, subject and reply headers.

Preserve threading using In-Reply-To and References headers where required.

Validate recipient addresses.

Apply sensible attachment size limits.

Avoid storing attachment binaries permanently in MongoDB.

Never send an AI-generated email automatically.

Require explicit user confirmation before sending.

Handle unknown send outcomes safely. Do not blindly retry a send request that may already have succeeded.

---

# 9. GMAIL SYNCHRONIZATION ENGINE

The synchronization engine is a major technical component of the project.

Use official Gmail APIs, including:

- users.messages.list
- users.messages.get
- users.threads.get
- users.history.list
- users.getProfile
- users.messages.modify
- users.messages.send
- users.drafts.create
- users.drafts.update
- users.drafts.delete
- users.drafts.send
- users.labels.list
- users.messages.attachments.get

Verify actual SDK method signatures.

## 9.1 Initial synchronization

After the user connects Gmail:

1. Create a synchronization state record.
2. Capture a Gmail mailbox history checkpoint.
3. Fetch the latest 100 emails initially.
4. Retrieve message metadata and required content.
5. Normalize MIME content.
6. Upsert messages into MongoDB.
7. Queue eligible messages for AI processing.
8. Emit synchronization progress.
9. Allow the user to use the inbox immediately as results arrive.
10. Continue historical synchronization gradually.
11. Replay mailbox changes from the captured checkpoint.
12. Persist synchronization progress safely.

Use configurable batch sizes.

Default Gmail fetch batch size: 20 messages.

Do not block the login request until synchronization finishes.

Use the Gmail message ID as the unique provider message identifier.

Persist historical synchronization pagination state where practical.

Support resuming an interrupted synchronization.

## 9.2 Incremental synchronization

Use Node-cron or a single appropriately coordinated scheduler.

Default polling interval: 60 seconds.

Each cycle should:

1. Identify connected users due for synchronization.
2. Acquire a per-account synchronization lock.
3. Read the last persisted Gmail history ID.
4. Call the Gmail History API.
5. Process new messages.
6. Process deleted messages.
7. Process changed labels.
8. Process relevant message updates.
9. Upsert changed records.
10. Queue only required AI jobs.
11. Persist the latest valid history checkpoint.
12. Release the synchronization lock.

Treat Gmail history IDs as opaque strings. Do not convert them into unsafe JavaScript numbers.

Advance the history checkpoint only when corresponding changes have been durably processed.

Do not miss changes that arrive during initial synchronization.

If the history ID becomes invalid or too old, perform an appropriate full resynchronization and obtain a new checkpoint.

## 9.3 Synchronization reliability

Implement:

- Idempotent writes.
- Duplicate message detection.
- Retry with exponential backoff and jitter.
- Rate-limit handling.
- Per-account distributed locks.
- Synchronization state persistence.
- Retry counters.
- Error details without sensitive information.
- Manual synchronization endpoint.
- Safe recovery from application restart.
- Token-expiration handling.

Do not repeatedly fetch the entire mailbox every minute.

## 9.4 Storage management

The project must remain within free database storage limits.

Synchronize and index recent emails first.

Expose configurable historical analysis and storage limits.

Allow the user to fetch older emails on demand from Gmail when the local cache reaches its configured limit.

Do not silently delete user Gmail messages to enforce local storage limits.

Distinguish:

- Gmail mailbox contents.
- Locally cached messages.
- AI-analyzed messages.
- Semantically indexed messages.

Display coverage and pending processing information in the UI.

Do not claim that every historical email has been analyzed when only a subset has completed processing.

---

# 10. EMAIL PREPROCESSING

Implement a dedicated email preprocessing pipeline.

The pipeline must handle:

- Base64URL decoding.
- Multipart MIME messages.
- Plain-text bodies.
- HTML bodies.
- Nested MIME structures.
- Character encodings.
- Inline attachments.
- Standard attachments.
- Missing email fields.
- Email signatures.
- Quoted reply history.
- Forwarded messages.
- Repeated whitespace.
- Very long messages.

Maintain separate representations:

- Original metadata.
- Safely rendered body.
- Normalized plain text.
- AI-processing text.
- Attachment metadata.
- Content hash.

Do not remove important information merely because it appears in a forwarded section.

Avoid duplicate analysis of repeated thread content where possible.

Compute a stable content hash.

If message content, relevant analysis context and pipeline version have not changed, avoid unnecessary AI reprocessing.

Do not repeatedly analyze an email just because the user marked it as read.

---

# 11. LOCAL AI ARCHITECTURE

Use Ollama as the default and only required real AI provider.

Default configuration:

```env
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_CHAT_MODEL=qwen2.5:1.5b
OLLAMA_EMBEDDING_MODEL=nomic-embed-text

AI_WORKER_CONCURRENCY=1
AI_CONTEXT_LENGTH=2048
AI_MAX_OUTPUT_TOKENS=512
AI_KEEP_ALIVE=0
```

The generation model must be configurable.

Do not hardcode a model name throughout multiple source files.

Create an AI provider interface that supports:

- generateStructured()
- generateText()
- embed()
- healthCheck()

Implement:

- OllamaProvider.
- MockAIProvider for tests and explicit demo mode.

## 11.1 Hardware optimization

Because the development machine has 8 GB RAM:

- Process only one inference request at a time.
- Coordinate inference globally across workers and API requests.
- Do not simultaneously load generation and embedding models unnecessarily.
- Limit context length.
- Limit output length.
- Use small batches.
- Allow CPU-only execution.
- Prioritize interactive AI requests.
- Unload idle models.
- Cache valid generated results.
- Use configurable inference timeouts.
- Process historical emails slowly.
- Allow AI processing to be paused and resumed.

Do not assume that setting concurrency to one on separate queues prevents simultaneous inference.

Implement a shared inference coordinator or a single execution queue for all Ollama requests.

Allow interactive operations to take priority over pending background operations without interrupting active inference unsafely.

Handle Ollama unavailability gracefully.

Never switch to a paid cloud provider automatically.

## 11.2 AI health

Implement a health check that identifies:

- Whether Ollama is reachable.
- Whether the configured generation model exists.
- Whether the embedding model exists.
- Whether the AI worker is available.
- Whether inference is currently busy.

Display AI availability in the frontend.

Gmail reading, searching, sending and other normal operations must continue if Ollama is unavailable.

---

# 12. AI EMAIL ANALYSIS PIPELINE

Use a hybrid rule-based and LLM-based processing pipeline.

Processing stages:

1. Fetch email.
2. Normalize email content.
3. Check analysis cache.
4. Perform deterministic preprocessing.
5. Perform lightweight classification.
6. Decide whether AI analysis is necessary.
7. Queue AI processing.
8. Generate structured output.
9. Validate output using Zod.
10. Verify extracted source evidence.
11. Normalize dates.
12. Deduplicate reminders and insights.
13. Reconcile existing tasks.
14. Store validated results.
15. Generate embeddings if eligible.
16. Emit frontend updates.

## 12.1 Rule-based filtering

Avoid unnecessary LLM calls for obvious low-value messages.

Use signals such as:

- Gmail category labels.
- Promotional content.
- Newsletter indicators.
- Sender patterns.
- Automated notification headers.
- Deadline-related keywords.
- Action-related keywords.
- User preferences.

Important keywords may include:

- Deadline.
- Submit.
- Interview.
- Assessment.
- Meeting.
- Registration.
- Payment.
- Due.
- Confirm.
- RSVP.
- Examination.
- Application.
- Required.
- Rescheduled.
- Cancelled.
- Extension.

Do not rely entirely on keywords because relevant emails may not contain obvious deadline words.

Store the reason an email was automatically skipped.

Provide a manual Analyze with AI option.

Do not automatically skip transactional messages that may contain payment deadlines or important booking information.

## 12.2 Email classification

Suggested categories:

- WORK.
- ACADEMIC.
- PLACEMENT.
- INTERVIEW.
- FINANCE.
- PERSONAL.
- TRAVEL.
- SHOPPING.
- PROMOTION.
- NEWSLETTER.
- SECURITY.
- OTHER.

Support user-editable categories.

Determine:

- Category.
- Priority.
- Whether an action is required.
- Whether a reply is required.
- Whether an event exists.
- Whether the message updates a previous task.

Priority levels:

- HIGH.
- MEDIUM.
- LOW.

AI classification must be distinguishable from Gmail's own importance flag.

## 12.3 Structured extraction

Use Ollama structured output support and JSON Schema.

Validate every output using Zod.

Example output contract:

```json
{
  "summary": "Software engineer recruitment assessment",
  "category": "PLACEMENT",
  "priority": "HIGH",
  "actionRequired": true,
  "replyRequired": false,
  "reminders": [
    {
      "title": "Complete online assessment",
      "description": "Submit the assessment before the stated deadline.",
      "type": "DEADLINE",
      "dateText": "December 12, 2026 at 11:59 PM IST",
      "dueAt": "2026-12-12T23:59:00+05:30",
      "datePrecision": "DATETIME",
      "priority": "HIGH",
      "sourceQuote": "The assessment must be completed before December 12, 2026 at 11:59 PM IST.",
      "confidence": 0.95
    }
  ],
  "insights": [
    {
      "text": "The assessment duration is 90 minutes.",
      "type": "REQUIREMENT",
      "sourceQuote": "The assessment duration is 90 minutes.",
      "confidence": 0.95
    }
  ],
  "possibleUpdates": []
}
```

AI-generated confidence is only a heuristic. Do not present it as a statistically calibrated probability.

Never trust source IDs generated by the LLM.

Attach the actual source message ID, user ID and thread ID in backend code.

If an extracted source quote cannot be verified against normalized email text, reject the item or mark it for review.

If the structured output is invalid:

1. Attempt one bounded regeneration or repair.
2. Validate the repaired output.
3. Store a clear processing failure if validation still fails.
4. Allow manual retry.

Do not invent missing fields.

## 12.4 Date normalization

Use deterministic date parsing in addition to AI.

Handle:

- Explicit dates.
- Relative dates.
- Date-only deadlines.
- Time ranges.
- Timezone abbreviations.
- Timezone offsets.
- Next Monday.
- Tomorrow.
- End of this week.
- Within seven days.
- Ambiguous dates.
- Missing years.

Relative dates must be resolved using the source email timestamp and applicable timezone, not the current system time.

Store date precision explicitly:

- DATETIME.
- DATE_ONLY.
- DATE_RANGE.
- UNKNOWN.

Store normalized UTC timestamps where a precise timestamp exists.

Preserve the original date text.

Preserve timezone information.

Do not silently assign an arbitrary time to a date-only deadline.

If a date is ambiguous, create a needs-review item instead of fabricating a deadline.

## 12.5 Long email handling

The local LLM has a limited context window.

Implement token-aware or conservative character-based chunking.

For long emails:

- Prioritize relevant sections.
- Preserve source offsets or references.
- Analyze chunks sequentially.
- Merge structured extraction results.
- Remove duplicates.

Account for prompt and response tokens when enforcing the context limit.

Do not silently truncate an email in a way that misrepresents extraction coverage.

---

# 13. SMART REMINDERS

Create a dedicated Reminders module and frontend tab.

Automatically extract:

- Deadlines.
- Meetings.
- Interviews.
- Assignments.
- Payment dates.
- Application dates.
- Registrations.
- Events.
- Follow-up tasks.

Each reminder must contain:

- ID.
- User ID.
- Title.
- Description.
- Type.
- Priority.
- Due date.
- Date precision.
- Original date text.
- Timezone.
- Status.
- Source email ID.
- Gmail message ID.
- Thread ID.
- Sender.
- Source quote.
- Confidence heuristic.
- Needs-review flag.
- Reminder notification time.
- Created timestamp.
- Updated timestamp.

Supported statuses:

- PENDING.
- COMPLETED.
- SNOOZED.
- CANCELLED.
- SUPERSEDED.

Overdue status may be derived from the due date and completion state rather than persisted as a conflicting state.

## 13.1 Reminder operations

Implement:

- Retrieve reminders.
- Filter by status.
- Filter by type.
- Filter by priority.
- Filter by date range.
- Sort by date descending.
- Sort by nearest deadline first.
- Sort by priority.
- Mark as completed.
- Reopen.
- Snooze.
- Edit incorrect information.
- Dismiss.
- Manually create a reminder.
- Link a reminder to an email.
- Configure notification time.
- Add eligible events to Google Calendar.

Default sort must be date descending, as requested.

Also provide nearest-first and priority-first options.

Separate overdue, upcoming, needs-review and completed reminders.

Unknown dates should appear in a separate section or at the end of date-s