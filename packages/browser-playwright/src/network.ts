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
  headers(): Promise<Record<string, string>>;
  isMainFrameNavigation(): boolean;
}

export interface BrowserRoute {
  request(): BrowserRequest;
  fulfill(response: { status: number; headers: Record<string, string>; body: Buffer }): Promise<void>;
  abort(errorCode?: "blockedbyclient"): Promise<void>;
}

export type BrowserHttpFetcher = (
  url: string,
  options: { timeoutMs: number; maxResponseBytes: number; headers: Record<string, string>; signal: AbortSignal },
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
  reservedResponseBytes: number;
  incompleteReasons: Set<string>;
  activeRequests: Set<AbortController>;
}

export function createBrowserNetworkState(): BrowserNetworkState {
  return {
    requestCount: 0,
    responseBytes: 0,
    reservedResponseBytes: 0,
    incompleteReasons: new Set(),
    activeRequests: new Set(),
  };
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
      addReason(state, "Browser blocked an unsupported non-GET request.");
      await abortRoute(route);
      return;
    }
    if (state.requestCount >= maxRequests) {
      addReason(state, `Browser request limit reached (${maxRequests}).`);
      await abortRoute(route);
      return;
    }
    state.requestCount += 1;

    const remainingBytes = maxTotalResponseBytes - state.responseBytes - state.reservedResponseBytes;
    if (remainingBytes <= 0) {
      addReason(state, `Browser response byte limit reached (${maxTotalResponseBytes} bytes).`);
      await abortRoute(route);
      return;
    }
    const requestByteLimit = Math.min(maxResponseBytes, remainingBytes);
    state.reservedResponseBytes += requestByteLimit;
    const controller = new AbortController();
    state.activeRequests.add(controller);

    try {
      const requestHeaders = await request.headers();
      const response = await fetcher(url.href, {
        timeoutMs,
        maxResponseBytes: requestByteLimit,
        headers: safeRequestHeaders(requestHeaders),
        signal: controller.signal,
      });
      if (isRedirect(response.statusCode)) {
        addReason(state, "Browser redirect responses are blocked because Chromium cannot revalidate each redirect hop.");
        await abortRoute(route);
        return;
      }
      if (response.bodyBytes.byteLength > requestByteLimit) {
        state.responseBytes = maxTotalResponseBytes;
        addReason(state, `Browser response byte limit reached (${maxTotalResponseBytes} bytes).`);
        await abortRoute(route);
        return;
      }
      state.responseBytes += response.bodyBytes.byteLength;
      const encoding = firstHeader(response.headers["content-encoding"]);
      if (encoding !== undefined && encoding.toLowerCase() !== "identity") {
        addReason(state, "Browser response used an unsupported content encoding.");
        await abortRoute(route);
        return;
      }
      if (hasHeader(response.headers, "set-cookie")) {
        addReason(state, "The page uses session cookies, which browser checks do not preserve.");
      }
      if (requestHeaders.cookie !== undefined || requestHeaders.authorization !== undefined) {
        addReason(state, "Browser supplied cookies and authorization are not forwarded by the safety policy.");
      }
      await route.fulfill({
        status: response.statusCode,
        headers: browserResponseHeaders(response, url, requestHeaders),
        body: response.bodyBytes,
      });
    } catch (error) {
      // The HTTP client may fail after reading an unknown partial body. Keep
      // the reservation charged so repeated failures cannot bypass the byte cap.
      state.responseBytes = Math.min(maxTotalResponseBytes, state.responseBytes + requestByteLimit);
      if (!controller.signal.aborted) addReason(state, `Browser request was blocked: ${errorMessage(error)}`);
      await abortRoute(route);
    } finally {
      state.reservedResponseBytes -= requestByteLimit;
      state.activeRequests.delete(controller);
    }
  };
}

export function abortActiveBrowserRequests(state: BrowserNetworkState): void {
  for (const controller of state.activeRequests) controller.abort();
}

function safeRequestHeaders(headers: Record<string, string>): Record<string, string> {
  const allowed = new Set([
    "accept", "accept-language", "content-type", "origin", "referer", "user-agent",
    "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "sec-fetch-user",
  ]);
  const safe: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const normalizedName = name.toLowerCase();
    if (allowed.has(normalizedName)) safe[normalizedName] = value;
  }
  return safe;
}

function browserResponseHeaders(
  response: HttpResponse,
  requestUrl: URL,
  requestHeaders: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {};
  const hopByHop = new Set([
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "set-cookie", "te", "trailer",
    "transfer-encoding", "upgrade",
  ]);
  for (const [name, rawValue] of Object.entries(response.headers)) {
    if (rawValue === undefined || hopByHop.has(name.toLowerCase())) continue;
    if (isRedirect(response.statusCode) && name.toLowerCase() === "content-length") continue;
    headers[name.toLowerCase()] = Array.isArray(rawValue) ? rawValue.join(", ") : rawValue;
  }
  const requestOrigin = requestHeaders.origin;
  if (requestOrigin !== undefined && requestOrigin.trim() !== requestUrl.origin &&
      headers["access-control-allow-origin"] === undefined) {
    // Playwright otherwise supplies a permissive CORS header while fulfilling this route.
    headers["access-control-allow-origin"] = "";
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

function hasHeader(headers: HttpResponse["headers"], name: string): boolean {
  return Object.keys(headers).some((headerName) => headerName.toLowerCase() === name);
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
