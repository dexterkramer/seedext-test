# GPT-6 Luna on five synthetic meetings

One live pass from Chrome through the [OpenAI Compose stack](README.md#optional-openai-extraction), using a fresh project, each meeting's owner, prompt `extract-2`, reasoning effort `none` and no escalation model. The simulator column comes from the [checked-in baseline](apps/worker/test/baseline.json). A/D means actions and decisions. Times sum processing attempts, excluding queueing and manual intervention. Token counts include every attempt.

| Meeting | Simulator A/D | Luna A/D | Seconds | Calls | Input | Cached subset | Output | USD estimate |
| ------- | ------------- | -------- | ------: | ----: | ----: | ------------: | -----: | -----------: |
| m-001   | 1/1           | 7/4      |   4.322 |     1 |  1172 |             0 |    373 |     0.000304 |
| m-004   | 1/0           | 16/20    |  36.585 |     9 | 55411 |         29004 |   3021 |     0.004441 |
| m-006   | 1/0           | 6/3      |   2.941 |     1 |  1020 |             0 |    246 |     0.000225 |
| m-008   | 0/0           | 4/0      |   2.460 |     1 |   523 |             0 |    125 |     0.000115 |
| m-012   | 1/0           | 4/2      |   2.713 |     1 |   777 |             0 |    200 |     0.000178 |
| Total   | 4/1           | 37/29    |  49.021 |    13 | 58903 |         29004 |   3965 |     0.005262 |

[Standard pricing](https://developers.openai.com/api/docs/models/gpt-6-luna) in USD per million tokens gives (29899 × 0.10 + 29004 × 0.01 + 3965 × 0.50) / 1000000. Cache writes are not separately identified. At 0.125 for all non-read input this would be about USD 0.00601. These are estimates before taxes or regional adjustments. All 13 calls reported usage.

## What to check when reproducing

- Open each meeting as its owner and request extraction once. Reload, expand **Extraction details** and check the draft count and source links. For m-004 use [the ledger query](scripts/openai/m004.sql) to inspect calls. Capture failed attempt durations before retrying. The panel shows only the latest duration and cumulative tokens.
- Four meetings completed directly. On m-004, five of nine responses failed validation across four chunks. The first generation failed after 22.155 s with three chunks saved and zero published items. **Retry extraction** reused those chunks, making three more calls on the last chunk in 14.430 s. Elapsed time from initial request to completion was 68.025 s including the pause. The ledger cannot distinguish a schema failure from an invalid reference here. Add safe validation reason codes before tuning retries.
- All 66 drafts had source references after reload. Spot checks included m-001 s20 assigned to u-104, m-004 s632, s774 and s1141, the m-006 bilingual 60/40 decision and separate reference tasks at s12 and s13. No m-012 action was linked to an internal user.
- Three m-008 drafts (s2, s4, s6) correspond to ongoing work in status updates. Review whether these should count as new commitments. An empty simulator result is not a negative label. Counts and valid links cannot establish semantic accuracy. Repeated runs and annotated references are needed to measure reliability, precision and recall.

## Diagnostic rerun of m-004

A separate fresh Compose project ran one more Chrome extraction with the same model, prompt, output schema, validation rules and retry budget. No manual retry was needed. Processing took 20.827 s. The browser displayed 19 actions and 20 decisions with sources after reload.

|  Call | Block | Result              | Input | Cached subset | Output | Provider ms |
| ----: | ----: | ------------------- | ----: | ------------: | -----: | ----------: |
|     1 |     1 | INVALID_DATE_FORMAT |  6967 |             0 |    232 |        6235 |
|     2 |     1 | Valid               |  6967 |          6964 |    199 |        2128 |
|     3 |     2 | Valid               |  6951 |             0 |    210 |        2270 |
|     4 |     3 | Valid               |  6961 |             0 |    391 |        3195 |
|     5 |     4 | Valid               |  5513 |             0 |    413 |        3649 |
| Total |       |                     | 33359 |          6964 |   1445 |       17477 |

The [ledger](scripts/openai/m004.sql), worker warning and Prometheus counter agreed on one rejection. Its 7199 tokens are included in the 34804 total. The first failing field was an action's `dueDate`. The provider schema allows a string or null. The local schema additionally requires a valid ISO calendar date. This failed before checking for literal support in the cited turns (`UNSUPPORTED_DATE`). No turn in any block contained a YYYY-MM-DD date and all accepted actions had null deadlines. A relative expression or malformed date could explain the result. The rejected value is intentionally unavailable.

The fourth block passed on its first call. The five earlier rejections had no diagnostic codes and cannot be attributed retrospectively. Variation across two runs cannot establish a quality or efficiency improvement. A future experiment could require null whenever the block contains no literal ISO date, while retaining local checks. This rerun changed diagnostics only.

## Date contract on m-004

One fresh Chrome run with GPT-6 Luna, the same reasoning and budget settings and the new `extract-3 / compact-v2` contract. The original profiles and databases were kept separate. Durations exclude manual waiting.

| Profile               | Calls | Invalid responses | Input (cached subset) | Output | Total tokens | Seconds | Actions / decisions |
| --------------------- | ----: | ----------------: | --------------------: | -----: | -----------: | ------: | ------------------: |
| extract-2 initial     |     9 |                 5 |         55411 (29004) |   3021 |        58432 |  36.585 |             16 / 20 |
| extract-2 diagnostics |     5 |                 1 |          33359 (6964) |   1445 |        34804 |  20.827 |             19 / 20 |
| extract-3             |     4 |                 0 |             26502 (0) |    901 |        27403 |  14.250 |             14 / 14 |

- All four calls completed on the first attempt. No literal ISO date existed in the 1142 turns. Every action had a null deadline. The ledger, metrics and logs showed no local date removals. The fallback that clears bad dates was exercised offline and with a fake model in integration. The live sample exercised the null-only contract.
- Compared with the diagnostic run, processing took 31.6% less time and used 21.3% fewer tokens. The input cache differed, so this is not a proportional cost saving. The first three blocks now end at s295, s596 and s899 instead of s297, s600 and s905. The one-turn overlap and full transcript coverage remain.
- All 28 drafts had sources after reload. Actions citing s632, s774 and s1141 retained the same internal assignees across all three runs. Two likely omissions need review. The previous runs cited s432–433 and s490–491 for an inventory and a specification. Both exchanges include commitments with relative deadlines. Neither exchange was cited in the new run, and a title keyword check found no equivalent. Conversely, s629–630 and s686–687 explicitly defer decisions and no longer appear as decision sources.
- A single run with changed chunk boundaries and variable model output cannot isolate the prompt effect or establish recall. Include commitments with relative deadlines in the next annotated evaluation and check that the action survives with a null date.

## Relative deadlines on m-004

The [v1 reference](scripts/openai/m004.reference.json) is a provisional agent annotation based on targeted review of the synthetic turns and earlier runs. It was fixed before the extract-4 call. It is neither independently adjudicated nor a held-out evaluation. Count explicit commitments once, using the final owner after reassignment. Count adopted policies and scope exclusions as decisions. Exclude possible improvements, conditional offers, deferred arbitrations, repeated summaries and implementation work implied only by a decision. The nine exclusions illustrate these rules.

With the relevant project's PostgreSQL service running, use `node scripts/openai/score-m004.mjs PROJECT`. The [scorer](scripts/openai/score-m004.mjs) reads the most recent completed OpenAI run for this fixture before human edits. A hit requires the same type and at least one annotated turn, including listed alternatives. Maximum one-to-one matching prevents duplicate credit. Precision divides hits by drafts, recall divides hits by the 30 reference facts, and F1 is their harmonic mean. These are evidence detection scores. A correct citation can mask a wrong title, owner or date. A paraphrase citing different evidence can miss. Timing coverage measures the presence of the action, not the accuracy of its deadline.

| Project               | Prompt    | Hits / extra / missed | Precision | Recall |    F1 | Actions with timing found |
| --------------------- | --------- | --------------------- | --------: | -----: | ----: | ------------------------: |
| seedext-luna          | extract-2 | 29 / 7 / 1            |     80.6% |  96.7% | 87.9% |                     14/14 |
| seedext-luna-diag     | extract-2 | 30 / 9 / 0            |     76.9% |   100% | 87.0% |                     14/14 |
| seedext-luna-dates    | extract-3 | 27 / 1 / 3            |     96.4% |  90.0% | 93.1% |                     12/14 |
| seedext-luna-relative | extract-4 | 29 / 10 / 1           |     74.4% |  96.7% | 84.1% |                     14/14 |

- One new Luna run via Chrome, 15.283 s, four valid calls, no retries, 26573 input tokens (zero cached) and 1258 output. The first three blocks ended at s294, s595 and s897. All 25 actions had null deadlines. Neither the provider ledger nor the drafts indicated any dates being discarded or invented.
- Action precision/recall changed from 92.9%/86.7% to 60%/100%. The inventory (s433) and specification (s491) returned with relevant titles. Decision precision/recall stayed at 100%/93.3%, with s966 missed instead of s909.
- Ten extra action drafts cite five policy decisions (s602, s716, s800, s966, s1049), two unassigned checks (s18, s919), the superseded commitment (s319) and two recap duplicates (s1136, s1138). Review these categories before promoting the new prompt. Repeated samples and independent annotation are needed before attributing the differences to the prompt alone.
- No relative dates were inferred. The meeting started Thursday 8 October 2026 at 09:00 UTC+02. The day number in s149 resolves the intended Friday to 16 October, while a nearest-Friday algorithm would select 9 October. Future inference should preserve the original expression and require confirmation where ambiguous.
