# How I used AI

I used Codex for repository inspection, implementation, tests, debugging and documentation. I chose the product boundaries, approved milestones and reviewed trade-offs such as adding bilingual UI catalogs and selecting the optional OpenAI adapter.

I kept the constraints in `AGENTS.md` and the acceptance gates in `IMPLEMENTATION_PLAN.md`. The agent used scripts to inspect fixture structure and counts. Tests exercised real PostgreSQL, RabbitMQ and Temporal services. A fake HTTP provider let us verify LangChain and LangGraph behavior without sending meeting content to a paid model.

One correction mattered for cost control. In M14 the first retry calculation used a source position. Two distinct conflicts could cite the same turn and share a retry slot. Review caught this before commit. The fix tracks the operation and group index. The regression in `apps/worker/test/semantic.integration.ts` checks that three conflicts spend separate calls with zero retries.

`IMPLEMENTATION_LOG.md` records failures and reruns. The browser test checks the review and sharing flow. It cannot establish how accurately a live model extracts commitments.
