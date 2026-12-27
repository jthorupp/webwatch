import assert from "node:assert/strict";
import test from "node:test";
import { runBrowserChecks, runtimeErrorsCheck, type BrowserProvider } from "../src/index.js";

test("runs independently selected browser checks and sorts their results deterministically", async () => {
  const provider: BrowserProvider = {
    id: "fixture-browser",
    async observe(url) {
      return {
        url,
        finalUrl: url,
        statusCode: 200,
        runtimeErrors: [
          { message: "zeta" },
          { message: "alpha" },
          { message: "alpha" },
        ],
        complete: true,
        incompleteReasons: [],
      };
    },
  };
  const first = await runBrowserChecks(provider, [runtimeErrorsCheck], "https://example.com/");
  const second = await runBrowserChecks(provider, [runtimeErrorsCheck], "https://example.com/");

  assert.deepEqual(first, second);
  assert.deepEqual(first.checks, ["runtime-errors"]);
  assert.deepEqual(first.findings.map((finding) => finding.message), [
    "Uncaught JavaScript error: alpha",
    "Uncaught JavaScript error: zeta",
  ]);
  assert.equal(first.findings.every((finding) => finding.type === "browser-runtime-error"), true);
});

test("rejects duplicate browser check IDs", async () => {
  const provider: BrowserProvider = {
    id: "fixture-browser",
    async observe(url) {
      return { url, runtimeErrors: [], complete: true, incompleteReasons: [] };
    },
  };
  await assert.rejects(
    runBrowserChecks(provider, [runtimeErrorsCheck, runtimeErrorsCheck], "https://example.com/"),
    /Browser check IDs must be unique/,
  );
});

test("preserves browser coverage gaps without presenting them as clean", async () => {
  const provider: BrowserProvider = {
    id: "fixture-browser",
    async observe(url) {
      return {
        url,
        runtimeErrors: [],
        complete: false,
        incompleteReasons: ["Browser navigation timed out.", "Browser navigation timed out."],
      };
    },
  };
  const result = await runBrowserChecks(provider, [runtimeErrorsCheck], "https://example.com/");

  assert.equal(result.complete, false);
  assert.deepEqual(result.incompleteReasons, ["Browser navigation timed out."]);
  assert.deepEqual(result.findings, []);
});

test("keeps finding IDs valid for runtime messages with unpaired surrogates", async () => {
  const provider: BrowserProvider = {
    id: "fixture-browser",
    async observe(url) {
      return {
        url,
        runtimeErrors: [{ message: "invalid \ud800 message" }],
        complete: true,
        incompleteReasons: [],
      };
    },
  };

  const result = await runBrowserChecks(provider, [runtimeErrorsCheck], "https://example.com/");

  assert.equal(result.findings.length, 1);
  assert.match(result.findings[0]?.id ?? "", /^browser-runtime-error:/);
});

test("attributes runtime error evidence to the page where each error occurred", async () => {
  const provider: BrowserProvider = {
    id: "fixture-browser",
    async observe(url) {
      return {
        url,
        finalUrl: "https://example.com/after-navigation",
        runtimeErrors: [
          { message: "error before navigation", sourceUrl: "https://example.com/before-navigation" },
          { message: "error after navigation", sourceUrl: "https://example.com/after-navigation" },
        ],
        complete: true,
        incompleteReasons: [],
      };
    },
  };

  const result = await runBrowserChecks(provider, [runtimeErrorsCheck], "https://example.com/");

  assert.deepEqual(result.findings.map((finding) => ({
    url: finding.url,
    sourceUrls: finding.evidence.sourceUrls,
  })), [
    {
      url: "https://example.com/after-navigation",
      sourceUrls: ["https://example.com/after-navigation"],
    },
    {
      url: "https://example.com/before-navigation",
      sourceUrls: ["https://example.com/before-navigation"],
    },
  ]);
});
