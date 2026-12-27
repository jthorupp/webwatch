# Architecture

WebWatch keeps scan orchestration and result models separate from the mechanisms used to perform checks. This lets the project add check types and execution environments without tying the core to a browser library or a hosted service.

## Browser checks

Browser support is a capability layer, not a dependency of the crawler or the core scan result model. The intended boundaries are:

- **Core contracts** define browser-neutral check inputs, capabilities, evidence, and findings.
- **Browser checks** implement one check each, such as runtime error collection, navigation behavior, responsive rendering, or screenshot capture. A check declares the browser capabilities it needs and returns structured results.
- **Browser providers** implement the browser-neutral session contract using an automation engine. `packages/browser-playwright` is the first provider; the automation engine stays out of the core package so another provider or engine can be added if requirements change.
- **Execution backends** decide where a provider runs. The current backend launches locally for developer use and CI. The same check contract can support a future worker backend on a container or managed computer.

The core schedules selected checks through a browser-neutral provider contract and aggregates findings without importing provider-specific types. The first implementation adds `packages/browser-playwright`, which provides a headless Chromium adapter, and `runtime-errors`, an independently selected check. Browser-specific configuration belongs to the provider or check that uses it. Shared settings such as timeouts, concurrency, and result limits belong at the execution boundary and should have conservative defaults.

### Execution environments

The initial target is a locally launched headless Chromium browser on supported developer operating systems and Linux CI. `webwatch browser install` installs the browser binary separately from WebWatch's lightweight default install. A deployment can pin the browser provider and browser version for reproducible results.

The provider boundary should leave room for connecting to an externally managed browser process. A future hosted product could schedule work onto isolated workers, including regular computers with a headed browser, a particular OS, browser channel, fonts, display, or input devices. Those machines can improve fidelity for selected real-user scenarios, but they are a separate execution backend and do not belong in the open-source core by default.

### Browser security

Browser navigation can trigger requests to scripts, images, frames, service workers, WebSockets, and other destinations. The existing HTTP client's URL and DNS protections do not automatically govern those browser requests.

The current adapter intercepts HTTP requests and resolves each target through the existing public-address validator and pinned HTTP client. Redirect responses are blocked because Chromium may follow a redirect without routing each hop through WebWatch. Public cross-origin HTTP(S) resources are allowed; top-level cross-origin navigation is blocked. Service workers, workers, WebSockets, WebTransport, WebRTC, and non-GET traffic are disabled. A local deny-only proxy catches browser egress that bypasses Playwright routing, and Chromium's sandbox is required. Per-request timeouts, response-size, total-response, and request-count limits make blocked or truncated coverage explicit. Browser request interception is useful for policy and evidence, but must not be treated as the only SSRF boundary. Browser workers should be isolated from credentials and internal networks.

## Agentic-readiness checks

Agentic readiness is an exploratory check family that should be able to use HTTP checks, browser checks, or both. Its metrics should be defined by WebWatch and backed by observable evidence. It should not be coupled to a particular browser provider.

The future configuration may include request profiles for staging or other non-production environments. A profile could add headers or explicitly replace existing header values. Such overrides must be scoped to the intended origin and scan, kept out of normal logs and findings when sensitive, and applied under the same network safety policy as other requests. The metric set and request-profile schema remain open design work.

## Extension and test guidance

Keep provider adapters in a dedicated package rather than adding the automation library to `packages/core`. Keep each check independently selectable and test the shared contracts against local fixture sites. Provider-specific tests should verify lifecycle, timeout, and cleanup behavior. Avoid creating a general plugin marketplace or remote orchestration system until there is a concrete second provider or execution backend to support.
