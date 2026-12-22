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
