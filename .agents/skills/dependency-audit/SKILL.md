---
name: dependency-audit
description: Review pnpm dependency and lockfile changes for necessity, provenance, compatibility, security, and build impact. Use for dependency PRs or an explicitly requested dependency audit.
---

# Audit dependencies

Default to a read-only review. Do not add, remove, update, pin, or override dependencies unless the user requested changes.

1. Inspect workspace manifests, `pnpm-lock.yaml`, pnpm configuration, and CI install/build commands. Enumerate direct dependency changes and the resolved versions they introduce.
2. For each new or upgraded direct dependency, identify the feature that needs it, whether an existing dependency or platform API can do the job, the package's runtime and engine constraints, and meaningful transitive additions.
3. Check lockfile consistency with manifests and workspace conventions. Verify exact pins, workspace links, importer changes, platform-specific packages, and install scripts where applicable.
4. Review whether the package is imported only where intended and whether it changes default installation, runtime, browser download, or published artifact behavior.
5. For security advisories or current package status, use authoritative, current sources when network access is available. If no live advisory check was run, label vulnerability status as not assessed; do not imply that static review establishes it.
6. Report only evidence-backed risks or unnecessary additions. Include package/version, affected path, practical impact, and smallest corrective action. Separate confirmed findings from unknowns.

When asked to make a dependency change, use `implement-change`, preserve pnpm conventions, update the lockfile with pnpm, and run the project checks required by `AGENTS.md`.
