import type { BrowserCheck, BrowserCheckExecutionResult, BrowserProvider, BrowserProviderOptions } from "./types.js";

export async function runBrowserChecks(
  provider: BrowserProvider,
  checks: BrowserCheck[],
  url: string,
  options: BrowserProviderOptions = {},
): Promise<BrowserCheckExecutionResult> {
  const checkIds = checks.map((check) => check.id);
  if (checkIds.some((id) => id.length === 0)) throw new TypeError("Browser check IDs must not be empty.");
  if (new Set(checkIds).size !== checkIds.length) throw new TypeError("Browser check IDs must be unique.");

  const observation = await provider.observe(url, options);
  const findings = checks.flatMap((check) => check.evaluate(observation)).sort(compareFindings);
  return {
    providerId: provider.id,
    checks: [...checkIds].sort(compareStrings),
    findings,
    complete: observation.complete,
    incompleteReasons: [...new Set(observation.incompleteReasons)].sort(compareStrings),
  };
}

function compareFindings(left: { url: string; type: string; id: string }, right: { url: string; type: string; id: string }): number {
  return compareStrings(left.url, right.url) || compareStrings(left.type, right.type) || compareStrings(left.id, right.id);
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
