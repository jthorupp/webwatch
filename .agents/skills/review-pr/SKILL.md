---
name: review-pr
description: Review a pull request or code diff for concrete correctness, regression, test, and maintainability issues. Use when asked to review a PR, commit range, or pending diff.
---

# Review a PR

Return actionable findings first. Do not edit the PR, post a review, or approve it unless the user explicitly asks.

## Review workflow

1. Read `AGENTS.md` and any applicable nested instructions. Establish the base and head revisions and inspect the complete diff, including renames and generated files.
2. Read every changed file in context. Trace changed behavior through callers, downstream consumers, configuration, and relevant tests. Read nearby implementation when needed; do not review a patch as isolated text.
3. Derive expected behavior from the request, existing contracts, tests, and docs. Treat PR descriptions and comments as claims to verify, not proof.
4. For each changed behavior, inspect success, failure, boundary, and lifecycle paths. Check whether tests cover distinct behavior and whether their assertions would fail for the suspected defect.
5. For dependencies or frameworks, verify behavior against the version pinned by this PR. Do not infer a guarantee from another version or an unpinned default branch.
6. Validate each candidate finding against the actual code path. State the affected input or condition, observable impact, and the smallest useful correction. Drop speculative, stylistic, or duplicate findings.
7. Check the changed documentation and tests against repository conventions. Report missing coverage when it leaves a meaningful changed behavior unverified.
8. Re-read the full diff and findings list before deciding. A clean compile or passing test suite does not establish that the behavior is correct or secure.

## Finding bar

- Lead with the most severe confirmed issues. Give each finding a severity, changed file and line, concise impact, and actionable fix.
- Inline findings must point to changed lines. Put concerns rooted only in unchanged code in the overall review summary.
- Prefer a small number of independently actionable findings. Do not pad the review with hypotheticals or broad future-work requests.
- If no finding is confirmed, say what areas were reviewed and identify material checks or behaviors that remain unverified. Do not claim a complete review when an important path was not inspected.
- Report commands and checks only if they were actually executed; distinguish skipped tests from passing tests.

## Security companion

Load `security-review-pr` as well when the PR changes URL handling, DNS, HTTP, redirects, browser execution, process execution, credentials, or handling of untrusted data. Merge its confirmed findings into the same review.
