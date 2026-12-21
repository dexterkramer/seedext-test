# Ideas beyond the next increment

[NEXT.md](NEXT.md) contains the delivery priorities. This backlog preserves other proposals and possible extensions. Each needs a scope decision before implementation. Priorities reflect risk and expected user benefit. They do not imply that any of these capabilities are deployed.

## Quick wins still open

| Idea               | First useful change                                                                                                                                       | How to check it                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Review shortcuts   | Add keyboard navigation between drafts and a shortcut to open evidence. Keep approval explicit and ignore shortcuts in forms.                             | Complete a review without a mouse in both languages.                                                  |
| Reading time       | Estimate reading time from word count and a documented reading speed. Keep it separate from recording duration.                                           | Check short, bilingual and two-hour meetings. Hide the estimate from share-only viewers.              |
| README screenshots | Illustrate evidence review, correction and restricted sharing with synthetic data. Include alt text.                                                      | Verify screenshots against a fresh simulator run and inspect them for private details before release. |
| Browser identity   | Add a favicon and localized page titles for distinguishing tabs.                                                                                          | Verify that meeting titles, search terms and names stay out of browser history.                       |
| Grafana dashboard  | Provision one dashboard in the existing monitoring overlay for job states, latency, failures, retries, token counters, queue depth and dependency health. | Run a simulated outage, recovery and retry. Verify that labels contain no customer identifiers.       |

## P0 · Protect customer data and recover safely

### Browser and API

- Integrate enterprise SSO with MFA, expiration and forced session revocation. Verify secure cookie settings, CSRF defenses and a restrictive Content Security Policy on the deployed frontend.
- Add PostgreSQL row-level security behind CASL. Test pooled connection reuse across tenants, privileged roles, background jobs and scoped full-text search before enabling it.
- Support meeting sensitivity classes, including HR and legal restrictions, with expiring grants and a restricted audit of transcript views. Recheck access after expiration and on each evidence lookup.
- Automate application security checks in isolated CI environments. Scan dependencies and container images, generate an SBOM, sign release artifacts and verify signatures before deployment.

### Infrastructure and data lifecycle

- Separate development, staging and production infrastructure, data and credentials. Use Terraform or OpenTofu for reproducible environments. Evaluate managed containers, PostgreSQL and RabbitMQ before taking on cluster management.
- Use TLS for PostgreSQL, RabbitMQ and Temporal. Give each service a distinct identity and database permissions. Evaluate mutual TLS between services. Restrict network paths and allowlist worker egress.
- Use a secret manager with rotation and revocation tests. Encrypt data and backups at rest with managed keys. Protect audit records independently against tampering.
- Define tenant retention rules, including exceptions for required records. Cover audio, transcripts, items, revisions, chunks, indexes, caches, workflow history, technical logs, backups and provider copies. Verify deletion and prevent restored backups from silently reintroducing deleted records.
- Set recovery point and recovery time targets. Exercise PostgreSQL point-in-time recovery and cross-service restoration. Check grants, corrections and outstanding work after recovery.

### Model privacy, failures and spend

- Detect sensitive fields before external calls. Evaluate reversible, tenant-local pseudonyms and restore identities only inside the trusted service. Measure missed identifiers and incorrect assignments. Free text can still identify people.
- Support model and data-category policies per tenant. Evaluate private or region-restricted inference for sensitive workloads. Check retention, model access and destination restrictions before enabling a provider.
- Extend adversarial evaluations to instructions embedded in multilingual turns, fabricated evidence and requests for other tenants’ data. Verify that the graph stays bounded and tools remain meeting-scoped.
- Add a platform spending ceiling alongside daily and monthly tenant limits. Pause new paid work on persistent provider failures or abnormal spending. Test recovery without releasing unresolved reservations prematurely.
- Reconcile provider usage statements with the call ledger, including timeouts and unconfirmed charges. Alert operators on quota exhaustion and sustained failure rates without exposing provider responses.

## P1 · Improve reliability, cost and product value

### Operations and asynchronous work

- Add a read-only diagnostic command for old outbox rows, dead letters, stalled runs, outstanding token reservations and mismatches between Temporal and PostgreSQL. Provide an operator view with authorized, audited, idempotent recovery actions.
- Define service targets for availability, extraction success and p50/p95/p99 latency. Alert on queue age, processing stalls and failed dependencies. Add filtered OpenTelemetry traces across HTTP, messaging and workflows. Keep raw inputs, credentials and model output out of telemetry.
- Give authorized administrators a tenant-specific cost and usage view with remaining budget. Keep high-cardinality and tenant-specific dimensions out of shared metrics.
- Version Temporal workflows and test replay against older histories. Drain or route older prompt versions during worker upgrades. Separate dispatch, message consumption and extraction workers if their scaling needs diverge.
- For future independent subscribers, version events, use separate queues and test duplicate deliveries, per-subscriber failures and dead-letter recovery. Possible subscribers include notifications, search indexing, CRM synchronization, analytics and signed webhook delivery.

### Model quality and economics

- Check whether evidence actually supports each extracted fact. Distinguish suggestions, intentions, commitments and decisions. Track cancellations, superseded decisions and conflicting passages across chunk boundaries. Test a deadline moving from Friday to Monday.
- Resolve relative dates using the meeting date and time zone only when unambiguous. Preserve unknown fields and support explicit abstention. Evaluate unsupported assignments and false certainty.
- Evaluate language switches within a turn and between speakers with human annotations. Use authorized live runs to measure whether a request in one language and a response in another produce one faithful item. Break results down by language, duration, meeting type and speaker count.
- Let reviewers identify missed items and classify corrections as wording, attribution, due date, unsupported claim or classification errors. With permission, curate examples for evaluation and require human review before promoting changes. Assess prompt and deterministic fixes before considering fine-tuning.
- Estimate cost before a long run. Track cost per recorded hour, correct action, correct decision and approval without edits, alongside reviewer time. Include retries, retrieval, consolidation, escalation and cached input in comparisons.
- Benchmark cache hints against actual provider cache hits. Route to the cheapest model that meets quality requirements and compare providers on identical authorized inputs. Trial shadow evaluation only with explicit consent and capped spend.
- For amended transcripts, explore reprocessing affected chunks and dependent context. Preserve the immutable original and human edits. Compare against full re-extraction before allowing reuse.

### Reviewer experience

- Synchronize source evidence with playback when authorized audio exists. Compare item revisions visually, including changes in assignee, deadline and approval state.
- Support bulk review with per-item version checks, explicit confirmation and a clear report of conflicts. Allow users to cancel a run while preserving charges already incurred and withholding partial drafts.
- Add comments, mentions and notifications for completion and sharing. Recheck authorization at delivery and keep confidential content out of notifications.
- Audit keyboard operation, focus management, screen-reader announcements, contrast and language switching against WCAG. Include both locales in accessibility checks.

### Engineering and releases

- Offer a Dev Container for reproducible onboarding. Automate dependency updates with Renovate or Dependabot. Enforce module boundaries in CI and record significant trade-offs in short architecture decision records.
- Use k6 to establish limits for concurrent extraction, tenant isolation under load, search latency and queue growth. Run regular resilience drills with worker restarts and dependency outages.
- Build once and promote the same artifact across environments. Test expand/contract migrations, feature flags, canary rollouts and rollback with active workflows.

## P2 · Expand when measured demand justifies it

- Replace polling with server-sent events if status traffic warrants it. Test reconnects, revocation and identity changes. Add cursor pagination for large meeting lists.
- Scale workers by backlog and provider capacity. Explore discounted batch inference for nonurgent workloads with explicit latency expectations.
- Evaluate hybrid PostgreSQL FTS and pgvector on measured lexical search misses. Apply authorization before ranking. Assess encrypted object storage for cold transcripts with tested restore and deletion paths.
- Add exports to Jira, Notion, Slack, Teams or calendars based on customer demand. Define a versioned external API and signed webhooks with replay protection and revocable access.
- Use mutation testing on critical authorization and persistence rules. Consider Storybook and visual regression tests for loading, failure, empty and translated states across screen sizes.
