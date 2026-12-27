import assert from "node:assert/strict";
import test from "node:test";
import type { ScanResult } from "@webwatch/core";
import { formatScanJson } from "./report.js";
import { runScanCommand } from "./scan-command.js";

function createResult(): ScanResult {
  return {
    startUrl: "https://example.com/",
    discoveredUrls: ["https://example.com/", "https://example.com/missing.png"],
    pages: [{
      url: "https://example.com/",
      finalUrl: "https://example.com/",
      statusCode: 200,
      contentType: "text/html",
      links: [],
      internalLinks: [],
      resources: [],
    }],
    stats: {
      pagesVisited: 1,
      pagesSucceeded: 1,
      pagesFailed: 0,
      linksFound: 1,
      uniqueUrlsDiscovered: 2,
      externalLinksSkipped: 0,
      duplicateLinksSkipped: 0,
      linksTruncated: 0,
      resourcesTruncated: 0,
      pagesTruncated: 0,
      redirectsFollowed: 0,
      durationMs: 18,
    },
    findings: [{
      id: "broken-image:https%3A%2F%2Fexample.com%2Fmissing.png",
      type: "broken-image",
      severity: "error",
      status: "failed",
      url: "https://example.com/missing.png",
      message: "Image returned HTTP 404.",
      evidence: { statusCode: 404, sourceUrls: ["https://example.com/"] },
    }],
    linkChecks: [{
      url: "https://example.com/missing.png",
      sourceUrls: ["https://example.com/"],
      status: "failed",
      statusCode: 404,
    }],
    resourceChecksTruncated: true,
  };
}

test("serializes structured JSON deterministically with findings, stats, and completeness", async () => {
  const result = createResult();
  result.stats.pagesTruncated = 2;
  result.stats.linksTruncated = 3;
  result.stats.resourcesTruncated = 4;
  result.stats.pagesFailed = 1;
  const first = formatScanJson(result);
  assert.equal(formatScanJson(result), first);

  const parsed: unknown = JSON.parse(first);
  assert.deepEqual(parsed, {
    ...result,
    completeness: {
      isComplete: false,
      reasons: [
        { type: "pages-failed", count: 1 },
        { type: "pages-truncated", count: 2 },
        { type: "links-truncated", count: 3 },
        { type: "resources-truncated", count: 4 },
        { type: "resource-checks-truncated" },
      ],
    },
  });

  const extended = createResult();
  extended.linkChecks = [{
    url: "https://example.com/about",
    sourceUrls: ["https://example.com/"],
    status: "unverified",
    reason: "cross-origin-redirect-blocked",
    error: "Blocked cross-origin redirect to https://about.example.net.",
  }];
  extended.findings.push({
    id: "unverified-internal-link:https%3A%2F%2Fexample.com%2Fabout",
    type: "unverified-internal-link",
    severity: "warning",
    status: "unverified",
    url: "https://example.com/about",
    message: "This internal link was not verified because the crawler blocked a cross-origin redirect.",
    evidence: {
      sourceUrls: ["https://example.com/"],
      error: "Blocked cross-origin redirect to https://about.example.net.",
      reason: "cross-origin-redirect-blocked",
    },
  });
  Object.assign(extended, { internalDebugInfo: "must not be serialized" });
  Object.assign(extended.stats, { internalCounter: 42 });
  Object.assign(extended.pages[0] ?? {}, { internalCacheKey: "private" });
  Object.assign(extended.findings[1] ?? {}, { internalDebugInfo: "private" });
  Object.assign(extended.findings[1]?.evidence ?? {}, { internalResolverData: "private" });
  Object.assign(extended.linkChecks[0] ?? {}, { internalResolverData: "private" });
  const projected = JSON.parse(formatScanJson(extended)) as {
    internalDebugInfo?: string;
    stats: { internalCounter?: number };
    pages: Array<{ internalCacheKey?: string }>;
    findings: Array<{ internalDebugInfo?: string; evidence: { internalResolverData?: string } }>;
    linkChecks: Array<{ status: string; reason?: string; internalResolverData?: string }>;
  };
  assert.equal(projected.internalDebugInfo, undefined);
  assert.equal(projected.stats.internalCounter, undefined);
  assert.equal(projected.pages[0]?.internalCacheKey, undefined);
  assert.equal(projected.findings[1]?.internalDebugInfo, undefined);
  assert.equal(projected.findings[1]?.evidence.internalResolverData, undefined);
  assert.equal(projected.linkChecks[0]?.status, "unverified");
  assert.equal(projected.linkChecks[0]?.reason, "cross-origin-redirect-blocked");
  assert.equal(projected.linkChecks[0]?.internalResolverData, undefined);
});

test("marks failed page fetches as incomplete even without another truncation limit", () => {
  const result = createResult();
  result.stats.pagesFailed = 1;
  result.stats.pagesSucceeded = 0;
  result.resourceChecksTruncated = false;

  const parsed = JSON.parse(formatScanJson(result)) as {
    completeness: { isComplete: boolean; reasons: Array<{ type: string; count?: number }> };
  };
  assert.equal(parsed.completeness.isComplete, false);
  assert.deepEqual(parsed.completeness.reasons, [{ type: "pages-failed", count: 1 }]);
});

test("writes only JSON to stdout and preserves finding exit code 1", async () => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runScanCommand(
    "https://example.com/",
    {},
    "json",
    { stdout: (message) => stdout.push(message), stderr: (message) => stderr.push(message) },
    async () => createResult(),
  );

  assert.equal(stdout.length, 1);
  const parsed = JSON.parse(stdout[0] ?? "") as { findings: Array<{ severity: string }> };
  assert.equal(parsed.findings[0]?.severity, "error");
  assert.deepEqual(stderr, []);
  assert.equal(exitCode, 1);
});

test("keeps human-readable output as the default format", async () => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const clean = createResult();
  clean.findings = [];
  clean.resourceChecksTruncated = false;
  const exitCode = await runScanCommand(
    "https://example.com/",
    {},
    undefined,
    { stdout: (message) => stdout.push(message), stderr: (message) => stderr.push(message) },
    async () => clean,
  );

  assert.match(stdout[0] ?? "", /^WebWatch scan: .*\nResult: CLEAN/);
  assert.deepEqual(stderr, []);
  assert.equal(exitCode, 0);
});

test("preserves clean and incomplete exit codes in JSON mode", async () => {
  const output = { stdout: () => {}, stderr: () => {} };
  const clean = createResult();
  clean.findings = [];
  clean.resourceChecksTruncated = false;
  assert.equal(await runScanCommand("https://example.com/", {}, "json", output, async () => clean), 0);

  const incomplete = createResult();
  incomplete.findings = [];
  assert.equal(await runScanCommand("https://example.com/", {}, "json", output, async () => incomplete), 2);
});

test("writes scan runtime errors to stderr without contaminating JSON stdout", async () => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runScanCommand(
    "https://example.com/",
    {},
    "json",
    { stdout: (message) => stdout.push(message), stderr: (message) => stderr.push(message) },
    async () => { throw new Error("Network unavailable."); },
  );

  assert.deepEqual(stdout, []);
  assert.deepEqual(stderr, ["Network unavailable."]);
  assert.equal(exitCode, 1);
});

test("merges browser findings and reports incomplete browser checks in human and JSON output", async () => {
  const clean = createResult();
  clean.findings = [];
  clean.resourceChecksTruncated = false;
  const browserFinding = {
    id: "browser-runtime-error:https%3A%2F%2Fexample.com%2F:failure",
    type: "browser-runtime-error" as const,
    severity: "error" as const,
    status: "failed" as const,
    url: "https://example.com/",
    message: "Uncaught JavaScript error: failure",
    evidence: { sourceUrls: ["https://example.com/"], error: "failure" },
  };
  const browserResult = {
    providerId: "fixture-browser",
    checks: ["runtime-errors"],
    findings: [browserFinding],
    complete: false,
    incompleteReasons: ["Browser navigation timed out after 15000 ms."],
  };
  const browserOperation = async () => browserResult;

  const human: string[] = [];
  const humanExitCode = await runScanCommand(
    "https://example.com/", {}, undefined,
    { stdout: (message) => human.push(message), stderr: () => {} },
    async () => clean, true, browserOperation,
  );
  assert.match(human[0] ?? "", /Result: FINDINGS \(INCOMPLETE\)/);
  assert.match(human[0] ?? "", /Browser checks: runtime-errors via fixture-browser \(incomplete\)/);
  assert.match(human[0] ?? "", /Browser check: Browser navigation timed out/);
  assert.equal(humanExitCode, 1);

  const json: string[] = [];
  const jsonExitCode = await runScanCommand(
    "https://example.com/", {}, "json",
    { stdout: (message) => json.push(message), stderr: () => {} },
    async () => clean, true, browserOperation,
  );
  const parsed = JSON.parse(json[0] ?? "") as {
    browserChecks: { complete: boolean; providerId: string };
    completeness: { isComplete: boolean; reasons: Array<{ type: string }> };
    findings: Array<{ type: string }>;
  };
  assert.deepEqual(parsed.browserChecks, {
    providerId: "fixture-browser",
    checks: ["runtime-errors"],
    complete: false,
    incompleteReasons: ["Browser navigation timed out after 15000 ms."],
  });
  assert.deepEqual(parsed.completeness, {
    isComplete: false,
    reasons: [{ type: "browser-checks-incomplete", reasons: ["Browser navigation timed out after 15000 ms."] }],
  });
  assert.deepEqual(parsed.findings.map((finding) => finding.type), ["browser-runtime-error"]);
  assert.equal(jsonExitCode, 1);
});

test("incomplete browser checks without findings return exit code 2", async () => {
  const clean = createResult();
  clean.findings = [];
  clean.resourceChecksTruncated = false;
  const exitCode = await runScanCommand(
    "https://example.com/", {}, "json", { stdout: () => {}, stderr: () => {} },
    async () => clean,
    true,
    async () => ({
      providerId: "fixture-browser",
      checks: ["runtime-errors"],
      findings: [],
      complete: false,
      incompleteReasons: ["Browser request limit reached (100)."],
    }),
  );
  assert.equal(exitCode, 2);
});
