# Next steps

To measure which prompts reduce correction work, I would start here.

1. **Build an annotated reference set.** Have reviewers label actions, decisions, supporting turns and unknown fields in the short (`m-001`), bilingual (`m-006`) and anonymous (`m-012`) meetings. Keep annotations separate from the fixtures. Reserve `m-004` to test evidence across chunk boundaries.
2. **Centralize prompts.** Let authorized reviewers edit prompts independently of application code. Publish immutable versions in a shared registry and record the version used for each run.
3. **Automate comparisons.** Establish a simulator baseline. With permission and a spend cap, compare prompt versions on identical inputs with fixed model settings. Include retries and review calls in token totals.
4. **Track semantic quality by version.** Measure precision and recall separately for actions and decisions. Track unsupported assignments, evidence accuracy and human corrections. Review regressions before promoting a new version.

**Optional meeting slugs.** Keep UUID links canonical. If readers need friendlier links, test an optional, non-sensitive alias after the UUID. Never derive it from a confidential meeting title. Ignore aliases for authorization and preserve links after renames.

Deployment beyond the local synthetic demo also requires trusted authentication.
