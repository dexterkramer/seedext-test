# Next steps

Estimates assume a senior engineer familiar with the codebase using supervised AI assistance. They include automated testing and human review. All eight items total 17.5–32 person-days.

**Next · Extraction quality (3–5 person-days).** Annotate the short, bilingual and anonymous meetings. Use `m-004` to test evidence across chunks. Automatically compare prompt versions on precision, recall, human corrections and cost per approved item.

## Pilot prerequisites · 10–17 additional person-days

- **Web and API (3–5).** Replace demo identities with OIDC and revocable sessions. Generate cross-tenant authorization tests in CI.
- **LLM controls (3–5).** Restrict sensitive data sent to models. Enforce provider permissions and spending caps per organization. Test prompt injection and concurrent budget reservations.
- **Deployment and recovery (4–7).** Use managed Temporal and scoped service credentials. Rehearse a database restore in staging and reconcile stalled workflows before replay.

## Later, as needs arise (person-days)

- **Prompt registry (1–3).** Let authorized reviewers publish and roll back tested versions independently of code.
- **Follow-up (2–4).** Let reviewers link commitments across recurring meetings. Recheck access to each meeting.
- **Scaling (1–2).** Consider Redis for shared rate limits once multiple API replicas serve traffic. Keep durable budgets in PostgreSQL.
- **Optional slugs (0.5–1).** Keep UUIDs canonical and allow only non-sensitive aliases. Never expose meeting titles in URLs.
