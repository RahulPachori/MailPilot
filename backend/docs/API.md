# Using the API

Import both Postman JSON files and select MailPilot Local. Start with POST /auth/demo (DEMO_MODE=true). Postman keeps its own cookie jar. For real Gmail, use the browser console on localhost:4000 after browser OAuth. Set credentials: "include" in the frontend. Do not copy Google OAuth tokens into requests. Replace id with the resource ID for each request. Mail IDs are Gmail IDs; reminder IDs and notification IDs are MongoDB _id values. Use a stable UUID sendKey for each logical send. Avoid running the entire collection: it includes live send, trash, disconnection and account deletion operations.

| Method | Route |
|---|---|
| GET | `/health` |
| GET | `/auth/google` |
| GET | `/auth/callback` |
| POST | `/auth/demo` |
| POST | `/auth/refresh` |
| POST | `/auth/logout` |
| GET | `/api/me` |
| POST | `/api/disconnect` |
| DELETE | `/api/account` |
| POST | `/api/sync` |
| GET | `/api/status` |
| GET | `/api/ai/health` |
| PATCH | `/api/settings` |
| GET | `/api/mail` |
| GET | `/api/mail/:id/html` |
| GET | `/api/mail/:id` |
| GET | `/api/threads/:id` |
| PATCH | `/api/mail/:id/category` |
| GET | `/api/mail/:id/files/:index` |
| GET | `/api/labels` |
| POST | `/api/mail/:id/action` |
| GET | `/api/drafts` |
| GET | `/api/drafts/:id` |
| POST | `/api/drafts` |
| PUT | `/api/drafts/:id` |
| DELETE | `/api/drafts/:id` |
| POST | `/api/send` |
| POST | `/api/ai/:task` |
| GET | `/api/jobs/:id` |
| GET | `/api/reminders` |
| POST | `/api/reminders` |
| PATCH | `/api/reminders/:id` |
| POST | `/api/reminders/:id/calendar` |
| GET | `/api/insights` |
| GET | `/api/followups` |
| GET | `/api/notifications` |
| PATCH | `/api/notifications/:id` |
| GET | `/api/analytics` |

## Request contracts

* Mail listing accepts folder (INBOX, ALL, SENT, DRAFT, STARRED, IMPORTANT, ARCHIVE, SPAM, TRASH), label, unread, important, category, q, limit (1–100) and cursor. Pass next as cursor for the following page. Gmail labels include UNREAD, STARRED and IMPORTANT. Attachment metadata supplies the indicator. The listing uses Gmail-formatted sender addresses.
* The detail endpoint fetches uncached messages directly when opened by ID. The HTML endpoint returns sanitized formatting or a null value for plain-text mail. /files/{index}?extract=1 returns up to ten pages of PDF text, including total page count. It does not perform OCR.
* Message actions take action = archive/trash/restore/read/unread/star/unstar/addLabel/removeLabel. Supply label for addLabel/removeLabel.
* Compose uses to, cc and bcc arrays of email addresses, subject, text and optional files (name and base64). For reply, replyAll or forward include mode and source Gmail ID. Forward requires recipients. Drafts create/update accept the same body. POST /api/send requires confirm=true, plus either compose fields or draftId, and a caller-generated Idempotency-Key header. Never reuse a key for different content.
* Analyze and reply take {"id":"GMAIL_ID"}. Search and ask take {"q":"What is my assessment deadline?"}. All four return HTTP 202 with jobId. Poll GET /api/jobs/{jobId} until completed or failed. Search returns ranked sources, ask returns source-verified quotations. A reply is never sent automatically.
* Mailbox chat uses POST /api/mailbox/gemini-chat with `{"question":"What did I receive today?","earlierQuestions":[],"cloudConsent":"gemini"}`. It returns `jobId` and `version: 3`. Poll `/api/jobs/{jobId}` for progress and results. The planner applies date bounds and mailbox filters to the seven-day cache. Counts, lists, and existence checks return `direct` locally. For content questions, local retrieval sends Gemini one bounded JSON payload with sender name and address, subject, received time, recipients, and body passages. `claims` holds verified citations and `localClaims` holds source-linked local findings. `localOnly` signals cloud generation was unavailable. `POST /api/ai/ask` accepts `q` and Gemini consent. `POST /api/ai/search` accepts `q` and searches locally. Analysis and reply drafting use the selected message and require `cloudConsent: "gemini"`.
* Reminders accept status, type, priority, from, until, group (upcoming, overdue, review, completed), sort (nearest or priority, default descending date) and offset. List pages contain up to 100. PATCH status to COMPLETED, PENDING or CANCELLED to complete, reopen or dismiss. Snooze with {"status":"SNOOZED","notifyAt":"2027-01-10T12:00:00Z"}. Edit title, dateOnly, dueAt, priority, notifyAt or needsReview. Use source to link a cached Gmail message. Calendar insertion requires optional consent, a reviewed timed reminder and explicit endAt.
* Daily briefings and due alerts appear in /api/notifications. Mark a notification read by PATCHing its ID. Followups list cached messages classified as requiring a reply. Analytics groups local messages by stage/category/priority. Coverage denominators refer to the cache.
* Missing/expired session returns 401. Send POST /auth/refresh once and retry the request. Send failures with ambiguous outcomes require inspecting Sent. Other typical statuses are 403 (origin/consent), 404 (unavailable), 409 (conflict), 422 (invalid data), 429 (rate limit) and 503 (provider unavailable).
