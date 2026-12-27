import type { HttpResponse } from "@webwatch/core";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_RESPONSE_BYTES = 16 * 1024 * 1024;
const DEFAULT_MAX_REQUESTS = 100;
const MAX_TIMEOUT_MS = 120_000;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_RESPONSE_BYTES = 100 * 1024 * 1024;
const MAX_REQUESTS = 1_000;

export interface BrowserRequest {
  url(): string;
  method(): string;
  isMainFrameNavigation(): boolean;
}

export interface BrowserRoute {
  request(): BrowserRequest;
  fulfill(response: { status: number; headers: Record<string, string>; body: Buffer }): Promise<void>;
  abort(errorCode?: "blockedbyclient"): Promise<void>;
}

export type BrowserHttpFetcher = (
  url: string,
  options: { timeoutMs: number; maxResponseBytes: number },
) => Promise<HttpResponse>;

export interface BrowserNetworkLimits {
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxTotalResponseBytes?: number;
  maxRequests?: number;
}

export interface BrowserNetworkState {
  requestCount: number;
  responseBytes: number;
  incompleteReasons: Set<string>;
}

export function createBrowserNetworkState(): BrowserNetworkState {
  return { requestCount: 0, responseBytes: 0, incompleteReasons: new Set() };
}

export function createSafeRequestHandler(
  startOrigin: string,
  limits: BrowserNetworkLimits,
  state: BrowserNetworkState,
  fetcher: BrowserHttpFetcher,
): (route: BrowserRoute) => Promise<void> {
  const timeoutMs = boundedInteger(limits.timeoutMs ?? DEFAULT_TIMEOUT_MS, "timeoutMs", 1, MAX_TIMEOUT_MS);
  const maxResponseBytes = boundedInteger(
    limits.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
    "maxResponseBytes",
    1,
    MAX_RESPONSE_BYTES,
  );
  const maxTotalResponseBytes = boundedInteger(
    limits.maxTotalResponseBytes ?? DEFAULT_MAX_TOTAL_RESPONSE_BYTES,
    "maxTotalResponseBytes",
    1,
    MAX_TOTAL_RESPONSE_BYTES,
  );
  const maxRequests = boundedInteger(limits.maxRequests ?? DEFAULT_MAX_REQUESTS, "maxRequests", 1, MAX_REQUESTS);

  return async (route) => {
    const request = route.request();
    let url: URL;
    try {
      url = new URL(request.url());
    } catch {
      addReason(state, "Browser blocked a request with an invalid URL.");
      await abortRoute(route);
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      addReason(state, "Browser blocked a non-HTTP request.");
      await abortRoute(route);
      return;
    }
    if (url.username.length > 0 || url.password.length > 0) {
      addReason(state, "Browser blocked a URL containing credentials.");
      await abortRoute(route);
      return;
    }
    if (request.isMainFrameNavigation() && url.origin !== startOrigin) {
      addReason(state, "Cross-origin browser navigation was blocked.");
      await abortRoute(route);
      return;
    }
    if (request.method() !== "GET") {
      addReason(state, `Browser blocked unsupported ${request.method()} request.`);
      await abortRoute(route);
      return;
    }
    if (state.requestCount >= maxRequests) {
      addReason(state, `Browser request limit reached (${maxRequests}).`);
      await abortRoute(route);
      return;
    }
    state.requestCount += 1;

    try {
      const response = await fetcher(url.href, { timeoutMs, maxResponseBytes });
      const encoding = firstHeader(response.headers["content-encoding"]);
      if (encoding !== undefined && encoding.toLowerCase() !== "identity") {
        addReason(state, "Browser response used an unsupported content encoding.");
        await abortRoute(route);
        return;
      }
      const nextResponseBytes = state.responseBytes + response.bodyBytes.byteLength;
      if (nextResponseBytes > maxTotalResponseBytes) {
        addReason(state, `Browser response byte limit reached (${maxTotalResponseBytes} bytes).`);
        await abortRoute(route);
        return;
      }
      state.responseBytes = nextResponseBytes;
      await route.fulfill({
        status: response.statusCode,
        headers: browserResponseHeaders(response),
        body: response.bodyBytes,
      });
    } catch (error) {
      addReason(state, `Browser request was blocked: ${errorMessage(error)}`);
      await abortRoute(route);
    }
  };
}

function browserResponseHeaders(response: HttpResponse): Record<string, string> {
  const headers: Record<string, string> = {};
  const hopByHop = new Set([
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer",
    "transfer-encoding", "upgrade", "set-cookie",
  ]);
  for (const [name, rawValue] of Object.entries(response.headers)) {
    if (rawValue === undefined || hopByHop.has(name.toLowerCase())) continue;
    if (isRedirect(response.statusCode) && name.toLowerCase() === "content-length") continue;
    headers[name] = Array.isArray(rawValue) ? rawValue.join(", ") : rawValue;
  }
  headers["content-length"] = String(response.bodyBytes.byteLength);
  return headers;
}

function isRedirect(statusCode: number): boolean {
  return statusCode === 301 || statusCode === 302 || statusCode === 303 || statusCode === 307 || statusCode === 308;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function boundedInteger(value: number, name: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be an integer from ${minimum} to ${maximum}.`);
  }
  return value;
}

function addReason(state: BrowserNetworkState, reason: string): void {
  state.incompleteReasons.add(reason);
}

async function abortRoute(route: BrowserRoute): Promise<void> {
  try {
    await route.abort("blockedbyclient");
  } catch {
    // The browser may have closed a request while the scan was shutting down.
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
