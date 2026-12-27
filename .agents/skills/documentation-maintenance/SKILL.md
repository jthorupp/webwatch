---
name: documentation-maintenance
description: Keep WebWatch documentation accurate when behavior, CLI commands, configuration, outputs, architecture, or security guarantees change.
---

# Maintain documentation

1. Identify the durable fact changed: user-visible behavior, CLI syntax, configuration, output schema, safety limit, architecture boundary, or operating procedure.
2. Locate the nearest existing source of truth. Check README, CLI help, architecture docs, scan-result docs, and package docs as relevant; do not update every file mechanically.
3. Compare the proposed wording with implementation and tests. Document current behavior and explicit limits; never claim a security guarantee that the code or deployment boundary does not enforce.
4. Update the smallest relevant section and its examples. Keep command names, defaults, exit codes, JSON shapes, and limits consistent with code.
5. Search for stale contradictory statements and duplicated descriptions affected by the change. Fix only material contradictions in scope.
6. Verify examples against implementation or tests when practical. Report what was updated, or why no doc change is needed.

Do not create a new documentation framework, repeat implementation details that types and code already explain, or rewrite unrelated prose.
