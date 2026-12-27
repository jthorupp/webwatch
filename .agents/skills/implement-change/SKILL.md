---
name: implement-change
description: Implement a WebWatch feature or bug fix with explicit behavior, focused regression coverage, security review where applicable, and verified project checks.
---

# Implement a change

Use this workflow for code changes. Keep the patch focused and make the result reviewable before reporting completion.

1. Read `AGENTS.md`, inspect the relevant code and tests, and identify existing abstractions and package ownership.
2. Restate the requested behavior as observable acceptance conditions. Resolve only material ambiguities; choose routine implementation details from project conventions.
3. Identify affected callers, failure modes, compatibility requirements, and security boundaries. For security-sensitive work, load `security-review-pr` during design and again for the final diff.
4. Add or update a focused regression test for new behavior or a bug fix. Tests should exercise behavior and edge cases, not just restate object fields or constructor inputs.
5. Implement the smallest cohesive change. Do not add future capabilities, dependencies, broad refactors, or unrelated formatting.
6. Update user or operator documentation when behavior, configuration, output, or safety guarantees change. Do not make docs stronger than the implementation.
7. Run the relevant tests, lint, typecheck, and build required by `AGENTS.md`. If a check is blocked or skipped, say so and why; never infer a pass.
8. Review the final diff for scope, accidental files, missing tests, and contradictions between implementation, tests, and docs. Fix issues found in that pass.

## Completion report

Summarize behavior changed, files or areas touched, checks actually run, and known limitations. Do not claim a task is complete while a required check or important acceptance condition remains unverified.
