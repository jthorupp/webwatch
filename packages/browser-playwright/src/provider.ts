import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { chromium, type Browser, type BrowserContext, type Route } from "playwright-core";
import type { BrowserObservation, BrowserProvider, BrowserProviderOptions } from "@webwatch/core";
import {
  abortActiveBrowserRequests,
  createBrowserNetworkState,
  createSafeRequestHandler,
  type BrowserRoute,
} from "./network.js";
import { startBrowserEgressGuard } from "./egress-guard.js";

const DEFAULT_NAVIGATION_TIMEOUT_MS = 15_000;
const DEFAULT_SETTLE_MS = 500;
const MAX_SETTLE_MS = 5_000;
const MAX_RUNTIME_ERRORS = 100;
const ROUTE_DRAIN_TIMEOUT_MS = 1_000;
const require = createRequire(import.meta.url);

export class PlaywrightBrowserProvider implements BrowserProvider {
  readonly id = "playwright-chromium";

  constructor(private readonly fetcher = defaultFetcher) {}

  async observe(value: string, options: BrowserProviderOptions = {}): Promise<BrowserObservation> {
    const url = normalizeStartUrl(value);
    const timeoutMs = boundedInteger(options.timeoutMs ?? DEFAULT_NAVIGATION_TIMEOUT_MS, "timeoutMs", 1, 120_000);
    const settleMs = boundedInteger(options.settleMs ?? DEFAULT_SETTLE_MS, "settleMs", 0, MAX_SETTLE_MS);
    const state = createBrowserNetworkState();
    const runtimeErrors: BrowserObservation["runtimeErrors"] = [];
    const browserPath = chromium.executablePath();
    if (!existsSync(browserPath)) {
      throw new Error("Chromium is not installed. Run `webwatch browser install`.");
    }

    // Playwright routing is the primary policy. The local deny-only proxy is a
    // second boundary for browser traffic that bypasses routing (workers, etc.).
    const egressGuard = await startBrowserEgressGuard();
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let finalUrl: string | undefined;
    let statusCode: number | undefined;
    let navigationFailed = false;
    const pendingRoutes = new Set<Promise<void>>();
    try {
      browser = await chromium.launch({
        headless: true,
        chromiumSandbox: true,
        proxy: { server: egressGuard.proxyServer, bypass: "<-loopback>" },
        args: ["--disable-quic"],
      });
      context = await browser.newContext({ serviceWorkers: "block" });
      const handleRequest = createSafeRequestHandler(url.origin, options, state, this.fetcher);
      await context.route("**/*", (route) => {
        const requestTask = handleRequest(asBrowserRoute(route));
        pendingRoutes.add(requestTask);
        void requestTask.finally(() => pendingRoutes.delete(requestTask));
        return requestTask;
      });
      await context.routeWebSocket("**/*", (webSocket) => {
        state.incompleteReasons.add("WebSocket connections are disabled by the browser safety policy.");
        webSocket.close();
      });

      const activePage = await context.newPage();
      await activePage.exposeFunction("__webwatchReportBlockedFeature", () => {
        state.incompleteReasons.add("Worker, WebTransport, and WebRTC features are disabled by the browser safety policy.");
      });
      await activePage.addInitScript(`(() => {
        const report = globalThis.__webwatchReportBlockedFeature;
        function blockedFeature() {
          void report?.();
          const error = new Error("This browser feature is disabled by WebWatch.");
          error.name = "WebWatchBlockedFeatureError";
          throw error;
        }
        for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "Worker", "SharedWorker", "WebTransport"]) {
          try { Object.defineProperty(globalThis, name, { configurable: false, value: blockedFeature }); } catch {}
        }
      })()`);
      context.on("page", (openedPage) => {
        if (openedPage !== activePage) {
          state.incompleteReasons.add("Popup pages are disabled by the browser safety policy.");
          void openedPage.close().catch(() => undefined);
        }
      });
      activePage.on("pageerror", (error) => {
        if (error.name === "WebWatchBlockedFeatureError") return;
        if (runtimeErrors.length < MAX_RUNTIME_ERRORS) {
          const sourceUrl = normalizeReportedUrl(activePage.url());
          runtimeErrors.push({
            message: sanitizeRuntimeMessage(error.message),
            ...(sourceUrl === undefined ? {} : { sourceUrl }),
          });
        } else {
          state.incompleteReasons.add(`Browser runtime error limit reached (${MAX_RUNTIME_ERRORS}).`);
        }
      });

      try {
        const response = await activePage.goto(url.href, { waitUntil: "domcontentloaded", timeout: timeoutMs });
        statusCode = response?.status();
        if (settleMs > 0) await activePage.waitForTimeout(settleMs);
      } catch (error) {
        navigationFailed = true;
        state.incompleteReasons.add(error instanceof Error && error.name === "TimeoutError"
          ? `Browser navigation timed out after ${timeoutMs} ms.`
          : "Browser navigation did not complete.");
      }
      finalUrl = normalizeReportedUrl(activePage.url());
      await activePage.close().catch(() => undefined);
      await drainRoutes(pendingRoutes, state);
    } finally {
      if (context !== undefined) await context.close().catch(() => undefined);
      if (browser !== undefined) await browser.close().catch(() => undefined);
      await egressGuard.close().catch(() => undefined);
    }

    return {
      url: url.href,
      ...(finalUrl === undefined ? {} : { finalUrl }),
      ...(statusCode === undefined ? {} : { statusCode }),
      runtimeErrors,
      complete: !navigationFailed && state.incompleteReasons.size === 0,
      incompleteReasons: [...state.incompleteReasons].sort(compareStrings),
    };
  }
}

export async function installChromium(): Promise<void> {
  const entry = require.resolve("playwright-core");
  const cli = join(dirname(entry), "cli.js");
  if (!existsSync(cli)) throw new Error("Could not locate the Playwright browser installer.");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "install", "chromium"], { stdio: "inherit" });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Chromium installation failed${code === null ? "." : ` with exit code ${code}.`}`));
    });
  });
}

function asBrowserRoute(route: Route): BrowserRoute {
  const request = route.request();
  return {
    request: () => ({
      url: () => request.url(),
      method: () => request.method(),
      headers: () => request.allHeaders(),
      isMainFrameNavigation: () => {
        if (!request.isNavigationRequest()) return false;
        try {
          return request.frame().parentFrame() === null;
        } catch {
          // A detached or unavailable frame must be treated conservatively.
          return true;
        }
      },
    }),
    fulfill: (response) => route.fulfill(response),
    abort: () => route.abort("blockedbyclient"),
  };
}

function normalizeStartUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("Invalid browser check URL.");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.hostname.length === 0) {
    throw new TypeError("Browser checks only support absolute HTTP and HTTPS URLs.");
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new TypeError("Browser check URLs must not contain credentials.");
  }
  return url;
}

function normalizeReportedUrl(value: string): string | undefined {
  try {
    return new URL(value).href;
  } catch {
    return undefined;
  }
}

function sanitizeRuntimeMessage(value: string): string {
  let sanitized = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    sanitized += code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029
      ? " "
      : character;
    if (sanitized.length >= 2_000) break;
  }
  return sanitized.slice(0, 2_000);
}

async function drainRoutes(pendingRoutes: Set<Promise<void>>, state: ReturnType<typeof createBrowserNetworkState>): Promise<void> {
  if (pendingRoutes.size === 0) return;
  const currentRoutes = [...pendingRoutes];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const completed = await Promise.race([
    Promise.allSettled(currentRoutes).then(() => true),
    new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), ROUTE_DRAIN_TIMEOUT_MS); }),
  ]);
  if (timer !== undefined) clearTimeout(timer);
  if (completed) return;
  state.incompleteReasons.add("Browser network requests did not finish before shutdown.");
  abortActiveBrowserRequests(state);
  await Promise.allSettled([...pendingRoutes]);
}

function boundedInteger(value: number, name: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be an integer from ${minimum} to ${maximum}.`);
  }
  return value;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

async function defaultFetcher(
  url: string,
  options: { timeoutMs: number; maxResponseBytes: number; headers: Record<string, string>; signal: AbortSignal },
) {
  const { fetchHttpResponse } = await import("@webwatch/core");
  return fetchHttpResponse(url, options);
}
