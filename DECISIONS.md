# Why review comes before sharing

A wrong assignment is easy to generate and costly to circulate. Every extracted item starts as a draft. An owner or participant can check the original turn, correct it and approve it. Editing approved content hides it from recipients until someone approves it again. Completing an action changes its execution status independently.

## Who can see what

The local identity selector makes the permission model demonstrable. Anyone can impersonate a fixture user, so this is a synthetic, local demo. The API resolves membership on every request. CASL policies and tenant constraints scope Prisma reads and writes. Ranked SQL search applies the same restrictions before counting and paging. Admins have no blanket access.

Only owners manage same-organization grants. Recipients see minimal meeting metadata and approved results. Assignment grants no access. This rejects the supplied `m-010` grant to `u-103` while keeping `u-201`. Anonymous speakers and outside participants remain labels unless an internal match is supported.

## What survives a failure

PostgreSQL relations enforce ownership, provenance and version constraints. JSONB holds variable extraction artifacts and usage. A correction, its revision and the audit event commit together. Stale edits return a conflict. The UI preserves the unsaved text for comparison.

The tRPC API commits a run and its outbox event together, then returns immediately. The consumer acknowledges delivery once Temporal confirms the workflow start. A stable workflow ID per generation makes redelivery safe. Temporal manages retries, validated chunks survive interruptions and only finalization publishes drafts.

## Why keep RabbitMQ

The outbox dispatcher could start Temporal directly for today’s single subscriber. I chose RabbitMQ to standardize asynchronous communication over AMQP. Publisher confirms, acknowledgements and redelivery reduce custom messaging code. Future services can each consume events at their own pace through separate queues. I accept longer startup and another service to monitor and recover.

## What deserves model tokens

The default simulator demonstrates the review loop with deterministic phrases. Optional model extraction covers every utterance, requests compact facts and source IDs, then checks references in code. Only selected conflicts or repeated invalid outputs can consume a second-model call. PostgreSQL reservations bound retries even when provider usage is unknown. This can overcharge the internal budget. Live extraction quality and cost remain unmeasured.
