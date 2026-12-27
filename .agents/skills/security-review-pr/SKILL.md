---
name: security-review-pr
description: Threat-review WebWatch changes involving URLs, network access, browsers, subprocesses, credentials, or untrusted input and output. Use alongside review-pr for applicable PRs.
---

# Security review for WebWatch

Find concrete violations of a trust boundary. Start from attacker-controlled input and trace it to a resource, process, or output. Do not treat a comment, test name, or documented claim as evidence that a control works.

## Review path

1. Identify attacker-controlled values, the affected resource, and the security property the code is meant to preserve.
2. Trace the value through parsing, normalization, validation, authorization or policy checks, use, redirects, retries, and reporting. Look for alternate paths that bypass the same control.
3. Verify the behavior at the pinned dependency and runtime versions whenever the guarantee depends on a library, browser, OS, or CLI.
4. Check failure behavior: timeout, cancellation, partial response, cleanup, concurrency, and whether incomplete work is reported as complete.
5. Check limits across the full lifecycle. Confirm they constrain allocation and work while data is arriving and under concurrency, not only after a response or report has already been buffered.
6. Confirm regression tests exercise the boundary and would fail if the protection were removed. Prefer a local fixture or injected seam over a live external target.

## WebWatch threat checklist

Apply only relevant items; do not turn this list into unrelated findings.

- **URLs and DNS:** allow only intended schemes; reject credentials and ambiguous forms; validate every resolved address; prevent rebinding by pinning the validated address used for the connection.
- **Redirects:** validate every hop before connecting. Confirm the HTTP client, browser, and framework cannot follow a redirect outside the validated path.
- **Browser egress:** account for navigations, subresources, frames, popups, workers, WebSockets, service workers, speculative connections, and any traffic that bypasses request interception. Interception alone is not network isolation.
- **Execution:** check browser sandbox settings, process arguments, executable selection, inherited environment, permissions, and cleanup around untrusted site code.
- **Budgets:** include concurrent and rejected work, response bytes consumed before rejection, retained runtime errors, and attacker-controlled reason or diagnostic cardinality.
- **Fidelity and policy:** confirm cookies, request headers, content negotiation, CORS, encodings, and URL fragments are either preserved safely or surfaced as a coverage limitation.
- **Untrusted output:** bound and sanitize site-controlled messages before IDs, evidence, logs, JSON, or terminal output. Test control characters and malformed Unicode.
- **Reporting:** a blocked, timed out, capped, unsupported, or abandoned check must not look complete. Ensure asynchronous work is drained or explicitly marked incomplete.

## Finding bar

For every finding, identify the attacker-controlled input, reachable code path, required conditions, security impact, and evidence in the changed code. Recommend the smallest fix that closes the path, plus a regression test when appropriate. Do not report a theoretical browser or dependency behavior until verified against the version in the lockfile. If an important guarantee depends on an external host control that this repository cannot enforce, state that limitation plainly rather than claiming the application is safe.
