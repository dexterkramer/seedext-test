# Next increment · Measure extraction quality

The demo proves that a reviewer can trace, correct and share a draft. It gives little evidence about how often a useful draft is produced. Before tuning prompts, I would build a small, human-reviewed evaluation set.

Start with the short review meeting (`m-001`), bilingual conversation (`m-006`) and anonymous recording (`m-012`). Have a reviewer mark actions, decisions, supporting turns and fields that must stay unknown. Keep these annotations separate from the fixtures. Reserve the long meeting (`m-004`) to check whether chunk boundaries lose evidence.

Run the simulator first. With explicit permission and a spend cap, run the same cases through the optional provider. Report missed and invented commitments, unsupported assignments, evidence accuracy and total charged tokens including retries and review. Show disagreements to a reviewer. Keep the simpler route unless the additional calls demonstrably reduce correction work.

Any deployment beyond this local synthetic demo also requires trusted authentication in place of the identity selector.
