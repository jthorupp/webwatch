import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright-core";
import { runBrowserChecks, runtimeErrorsCheck } from "@webwatch/core";
import { PlaywrightBrowserProvider } from "../src/provider.js";

const browserInstalled = existsSync(chromium.executablePath());

test("renders a page and reports uncaught JavaScript errors", { skip: !browserInstalled }, async () => {
  const html = Buffer.from("<script>throw new Error('fixture runtime failure')</script>");
  const provider = new PlaywrightBrowserProvider(async () => ({
    statusCode: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    body: html.toString("utf8"),
    bodyBytes: html,
  }));

  const result = await runBrowserChecks(provider, [runtimeErrorsCheck], "https://example.com/");

  assert.equal(result.complete, true);
  assert.equal(result.providerId, "playwright-chromium");
  assert.equal(result.findings.length, 1, JSON.stringify(result.findings));
  assert.match(result.findings[0]?.message ?? "", /fixture runtime failure/);
});

test("marks blocked cross-origin navigation as incomplete", { skip: !browserInstalled }, async () => {
  const html = Buffer.from("<script>location.href='https://other.example/redirected'</script>");
  const provider = new PlaywrightBrowserProvider(async () => ({
    statusCode: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    body: html.toString("utf8"),
    bodyBytes: html,
  }));

  const observation = await provider.observe("https://example.com/");

  assert.equal(observation.complete, false);
  assert.ok(observation.incompleteReasons.includes("Cross-origin browser navigation was blocked."));
});

test("does not follow a browser redirect response", { skip: !browserInstalled }, async () => {
  let fetchCount = 0;
  const provider = new PlaywrightBrowserProvider(async () => {
    fetchCount += 1;
    return {
      statusCode: 302,
      headers: { location: "https://other.example/" },
      body: "",
      bodyBytes: Buffer.alloc(0),
    };
  });

  const observation = await provider.observe("https://example.com/");

  assert.equal(fetchCount, 1);
  assert.equal(observation.complete, false);
  assert.ok(observation.incompleteReasons.some((reason) => reason.includes("redirect responses are blocked")));
});

test("preserves fragments in browser route URLs", { skip: !browserInstalled }, async () => {
  const html = Buffer.from("<main>hash route</main>");
  const provider = new PlaywrightBrowserProvider(async () => ({
    statusCode: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    body: html.toString("utf8"),
    bodyBytes: html,
  }));

  const observation = await provider.observe("https://example.com/#/dashboard");

  assert.equal(observation.url, "https://example.com/#/dashboard");
  assert.equal(observation.finalUrl, "https://example.com/#/dashboard");
});

test("aborts a browser request that remains active at shutdown", { skip: !browserInstalled }, async () => {
  const html = Buffer.from("<img src='/pending.png'>");
  const provider = new PlaywrightBrowserProvider(async (url, options) => {
    if (url.endsWith("/pending.png")) {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new Error("request aborted")), { once: true });
      });
    }
    return {
      statusCode: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: html.toString("utf8"),
      bodyBytes: html,
    };
  });

  const observation = await provider.observe("https://example.com/", { settleMs: 0 });

  assert.equal(observation.complete, false);
  assert.ok(observation.incompleteReasons.includes("Browser network requests did not finish before shutdown."));
});

test("blocks workers before they can open a WebSocket", { skip: !browserInstalled }, async () => {
  const html = Buffer.from(`<script>new Worker(URL.createObjectURL(new Blob(['new WebSocket("ws://127.0.0.1:9/")'])))</script>`);
  let fetchCount = 0;
  const provider = new PlaywrightBrowserProvider(async () => {
    fetchCount += 1;
    return {
      statusCode: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: html.toString("utf8"),
      bodyBytes: html,
    };
  });

  const observation = await provider.observe("https://example.com/");

  assert.equal(fetchCount, 1);
  assert.equal(observation.complete, false);
  assert.ok(observation.incompleteReasons.some((reason) => reason.includes("Worker, WebTransport, and WebRTC")));
});

test("marks popup pages incomplete and closes them", { skip: !browserInstalled }, async () => {
  const html = Buffer.from("<script>window.open('about:blank')</script>");
  const provider = new PlaywrightBrowserProvider(async () => ({
    statusCode: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    body: html.toString("utf8"),
    bodyBytes: html,
  }));

  const observation = await provider.observe("https://example.com/");

  assert.equal(observation.complete, false);
  assert.ok(observation.incompleteReasons.includes("Popup pages are disabled by the browser safety policy."));
});
