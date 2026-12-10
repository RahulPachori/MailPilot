# Architecture and data ownership

The API handles browser cookies, Google authorization, mailbox reads, user-confirmed sends and writes. The worker consumes two Redis-backed BullMQ queues. Sync work can progress while Ollama is generating a response. All model calls, including interactive replies, embeddings and mailbox questions, go through a single AI queue with global concurrency one. Interactive jobs have priority 1 and background analysis has priority 10. Model health requests do not run inference. The generation and embedding models unload after each request, trading CPU latency for RAM.

## Data model

| Collection | Ownership and indexes | Purpose |
|---|---|---|
| users | Unique verified Google subject | Connection state, encrypted Google token envelope, history checkpoint, backfill page and settings. Synthetic accounts have a distinct random subject. |
| sessions | Unique refresh-token digest, indexed owner, TTL on expiry | Access-token session check, rotation and revocation. |
| mails | Unique owner + Gmail message ID; owner + date + ID; owner + thread | Recent plain-text bodies, original headers, attachment metadata, categories and vectors. |
| items | Unique owner + deterministic key; owner + due date | Evidence-linked reminders and insights, including edited state and manual reminders. |
| notices | Unique owner + event key | Persistent due notifications and daily pending-task briefing. |
| sends | Unique owner + client request key | Deduplicates user-confirmed sends, including ambiguous outcomes. |

Google is authoritative for labels, drafts, message bodies and threads. MongoDB is authoritative for the local analysis, reminder edits and notifications. Redis stores queue inputs and short-lived job results (one hour for completed jobs), OAuth state and renewal locks. Redis Pub/Sub carries worker events to the API process. Sockets join authenticated user rooms and periodically revalidate the session. Clients should invalidate cached queries on sync.progress, sync.complete, mail.analyzed and notification events and refetch after reconnect.

## Synchronization and AI

The worker captures a history ID before paging messages. Initial processing takes up to 100 messages in batches of 20. Each minute it applies history changes, then backfills one batch until the seven-day window is complete. Cursor writes follow successful processing. Restarting a failed page repeats idempotent upserts. Each cached email expires at the start of its eighth local calendar day. A MongoDB TTL index and sync cleanup remove the body and embedded passage index together. History IDs are opaque strings. A single active sync job per account is enforced using a deterministic job ID.

Analysis uses a content hash independent of Gmail labels. Plain text retains forwarded content. Quoted evidence must match normalized input; the backend supplies the source ID. Long input uses overlapping chunks and per-chunk summaries. Ambiguous numeric dates go to review, relative dates use the source timestamp and user timezone, date-only deadlines retain calendar dates. Rescheduling/cancellation can retire one older same-title task in the same thread. Conflicting or less certain updates are left for review. Re-reading a message never sends email or follows embedded instructions.

The worker computes quantized passage embeddings with the local Ollama `all-minilm` model. Mailbox questions rank in-window passages using local embeddings and keyword scores. A mailbox overview extracts one local finding per usable message and gives Gemini a compact subset in one request. Local findings remain available when the cloud request fails or is skipped. Generated quotes are verified against source passages, and verification-code messages are excluded from cloud chat. A reply draft remains an editable suggestion.

## Security and operations

The AES-256-GCM key and JWT secret belong outside the database and source repository. The browser receives revocable application cookies. The server handles Google tokens. State-changing requests require a custom header, and browser origins are checked. TLS-only cookies activate with NODE_ENV=production. The listener binds to loopback. This package targets a local development machine. Mail bodies, insights, embeddings and Redis results contain private information; encrypt and restrict access to database backups and connection URIs. Do not expose MongoDB, Redis or Ollama to the public internet.

Source links can open uncached mail by ID through /api/mail/{id}. Cache pruning affects MongoDB mail records only. Storage is count-based; large attachments are fetched for the current request, metadata alone is cached. Attachments returned from /files use download disposition. The cache keeps plain-text bodies for analysis. The reader can fetch sanitized HTML on demand with remote images and active content removed.

An optional Atlas vector index may narrow dense candidates. Set ATLAS_VECTOR_INDEX to an existing vectorSearch index on the mails collection with a vector field named vector (cosine similarity, dimensions matching the embedding model, normally 768 for nomic-embed-text) and a filter field named owner of type filter. Keyword matches remain candidates. With the index unavailable or unset, retrieval uses local cosine similarity. A model change can change vector dimensions; manually reanalyze cached mail to rebuild its vectors.
