# WebWatch Agent Skills

These skills are short, repository-specific workflows. Load only the skill that matches the task; load `security-review-pr` alongside `review-pr` when a change crosses a security boundary.

| Skill | Use it for |
| --- | --- |
| `review-pr` | Reviewing a PR or diff for concrete defects, test gaps, and regressions. |
| `security-review-pr` | A focused threat review of URL, network, browser, process, or untrusted-data changes; also use as a review companion when applicable. |
| `implement-change` | Implementing a feature or bug fix with clear behavior, regression coverage, and project checks. |
| `diagnose-ci-failures` | Finding the cause of failed CI checks and proposing a narrow fix. |
| `documentation-maintenance` | Deciding whether code changes require docs and keeping the source of truth accurate. |
| `dependency-audit` | Read-only review of dependency and lockfile changes or a requested maintenance audit. |

Do not run every workflow on every task. Follow `AGENTS.md` for project-wide requirements and report any check that could not be completed.
