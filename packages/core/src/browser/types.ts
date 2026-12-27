import type { Finding } from "../finding.js";

export interface BrowserProviderOptions {
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxTotalResponseBytes?: number;
  maxRequests?: number;
  settleMs?: number;
}

export interface BrowserObservation {
  url: string;
  finalUrl?: string;
  statusCode?: number;
  runtimeErrors: Array<{ message: string; sourceUrl?: string }>;
  complete: boolean;
  incompleteReasons: string[];
}

export interface BrowserProvider {
  readonly id: string;
  observe(url: string, options?: BrowserProviderOptions): Promise<BrowserObservation>;
}

export interface BrowserCheck {
  readonly id: string;
  evaluate(observation: BrowserObservation): Finding[];
}

export interface BrowserCheckExecutionResult {
  providerId: string;
  checks: string[];
  findings: Finding[];
  complete: boolean;
  incompleteReasons: string[];
}
