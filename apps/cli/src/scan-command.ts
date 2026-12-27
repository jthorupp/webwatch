import type { BrowserCheckExecutionResult, BrowserProviderOptions, ScanOptions, ScanResult } from "@webwatch/core";
import { compareFindings, scan } from "@webwatch/core";
import { formatScanJson, formatScanReport, getScanExitCode } from "./report.js";

export interface ScanCommandOutput {
  stdout(message: string): void;
  stderr(message: string): void;
}

type ScanOperation = (url: string, options: ScanOptions) => Promise<ScanResult>;
type BrowserScanOperation = (
  url: string,
  options: BrowserProviderOptions,
) => Promise<BrowserCheckExecutionResult>;

export async function runScanCommand(
  url: string,
  options: ScanOptions,
  format: "json" | undefined,
  output: ScanCommandOutput,
  scanOperation: ScanOperation = scan,
  browserEnabled = false,
  browserOperation?: BrowserScanOperation,
): Promise<0 | 1 | 2> {
  try {
    let browser: BrowserCheckExecutionResult | undefined;
    if (browserEnabled) {
      if (browserOperation === undefined) throw new Error("Browser checks are not configured.");
      browser = await browserOperation(url, { timeoutMs: options.timeoutMs });
    }
    let result = await scanOperation(url, options);
    if (browser !== undefined) {
      result = {
        ...result,
        findings: [...result.findings, ...browser.findings].sort(compareFindings),
        browserChecks: {
          providerId: browser.providerId,
          checks: [...browser.checks],
          complete: browser.complete,
          incompleteReasons: [...browser.incompleteReasons],
        },
      };
    }
    output.stdout(format === "json" ? formatScanJson(result) : formatScanReport(result));
    return getScanExitCode(result);
  } catch (error) {
    output.stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
