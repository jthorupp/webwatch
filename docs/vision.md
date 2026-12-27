# WebWatch vision

WebWatch aims to give developers a practical way to catch changes that make websites worse. It will be a CLI that fits into local development and automation workflows, with clear, actionable results.

The intended quality checks include:

- Crawling pages and links
- Browser-based checks
- Resource validation
- Visual comparisons
- Exploratory agentic-readiness checks based on WebWatch-defined, evidence-backed metrics

The first milestone is a small, maintainable foundation. The initial crawler fetches static HTML and follows same-origin links; browser checks and broader infrastructure remain outside this scope.

Browser checks should grow as independent checks over a replaceable browser execution layer. WebWatch should be able to start with a local headless browser, then support other browser engines and execution environments without making the core depend on one automation library. A later hosted offering may run checks on managed workers or regular computers to better represent real user environments.

Agentic readiness is an exploratory product direction. WebWatch may define its own configurable metrics for how effectively agents can discover and use a site. Checks may need configurable request headers, including explicitly replacing headers, so teams can evaluate non-production behavior. The metrics, check types, and configuration model are not yet defined.
