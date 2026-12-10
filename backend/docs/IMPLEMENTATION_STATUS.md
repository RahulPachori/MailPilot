# Delivery and verification

The archive contains the backend, worker, Windows setup, API reference, Postman requests, CI test workflow, lockfile and synthetic installation check. The supplied specification stops mid-sentence in section 13.1. The frontend is outside this delivery.

## Verified here

* Dependencies installed on Linux with Node 24. Tests run without external credentials. ESLint passed.
* Four Node tests cover authenticated encryption and corruption, evidence checks, chunk coverage and vector scoring.
* Fourteen Vitest/Supertest tests cover HTTP access boundaries, date normalization, model output retry, the explicit demo provider, Gmail MIME encoding/parsing and history checkpoint success, expiration and partial failure using provider doubles.
* A clean extraction and lockfile-based install are part of the final packaging check. Built files exclude .env, node_modules, private credentials and mailbox data.

## Checks that need your environment

A Windows machine, live MongoDB, Redis and Ollama services, a Google test user and OAuth credentials were unavailable during verification. No real email was sent and no Calendar event was created. The setup guide walks through the Redis compatibility test and the local end-to-end demo before real sign-in. Next confirm your mailbox sync, create a draft, send it to yourself once, analyze one known deadline and confirm its source and timezone.

## Behavior to account for during evaluation

* The cache covers up to CACHE_LIMIT messages, default 500. Indexing and analysis cover cached eligible mail, and status exposes their coverage. Atlas limits total bytes across cached content, indexes and durable derived records. Storage and Redis free-plan limits depend on your mailbox.
* Plain-text rendering preserves forwarded/quoted sections. Overlapping chunk deduplication works on verified evidence. Generated summaries and reply suggestions require user review. Small models can omit deadlines or emit invalid JSON. Very large emails and attachments are fetched into memory by the MIME parser.
* Date-only reminders have no automatic clock time. Set notifyAt to receive a timed alert. Ambiguous dates and date ranges require review; calendar export currently accepts confirmed timed items. IST is interpreted as India Standard Time. UTC defines daily briefing rollover.
* Cancellation/reschedule matching is conservative. A different title or a different thread needs manual review. Followups are AI reply-required candidates; they can remain on the list after an outgoing reply. Daily briefings summarize pending reminder counts.
* Google is authoritative for mailbox actions. Failed or timed-out sends are not automatically retried. When disconnected you can still read previously cached data. Account deletion purges the local account and its records. Queue results expire under their retention policy.
* The optional Atlas vector index must be created in your own cluster; the default local vector calculation works without it. Tracking images never load from the plain-text API. PDF extraction is user-triggered and limited to ten pages.
