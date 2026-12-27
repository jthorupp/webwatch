import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";
import { chromium, type BrowserContext, type Page, type Route } from "playwright-core";
import type { BrowserObservation, BrowserProvider, BrowserProviderOptions } from "@webwatch/core";
import {
  createBrowserNetworkState,
  createSafeRequestHandler,
  type BrowserRoute,
} from "./network.js";

const DEFAULT_NAVIGATION_TIMEOUT_MS = 15_000;
const DEFAULT_SETTLE_MS = 500;
const MAX_SETTLE_MS = 5_000;
const MAX_RUNTIME_ERRORS = 100;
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

    const browser = await chromium.launch({ headless: true });
    let context: BrowserContext | undefined;
    let finalUrl: string | undefined;
    let statusCode: number | undefined;
    let navigationFailed = false;
    try {
      context = await browser.newContext({ serviceWorkers: "block" });
      const activePage = await context.newPage();
      await activePage.exposeFunction("__webwatchReportBlockedFeature", (feature: string) => {
        state.incompleteReasons.add(`${feature} is disabled by the browser safety policy.`);
      });
      await context.addInitScript(() => {
        const report = (globalThis as typeof globalThis & {
          __webwatchReportBlockedFeature?: (feature: string) => Promise<void>;
        }).__webwatchReportBlockedFeature;
        class WebWatchBlockedFeatureError extends Error {
          constructor() {
            super("This browser feature is disabled by WebWatch.");
            this.name = "WebWatchBlockedFeatureError";
          }
        }
        const blockedPeerConnection = function (): never {
          void report?.("WebRTC");
          throw new WebWatchBlockedFeatureError();
        };
        Object.defineProperty(globalThis, "RTCPeerConnection", { value: blockedPeerConnection });
        Object.defineProperty(globalThis, "webkitRTCPeerConnection", { value: blockedPeerConnection });
      });

      const handleRequest = createSafeRequestHandler(url.origin, options, state, this.fetcher);
      await context.route("**/*", (route) => handleRequest(asBrowserRoute(route, activePage)));
      context.routeWebSocket("**/*", (webSocket) => {
        state.incompleteReasons.add("WebSocket connections are disabled by the browser safety policy.");
        webSocket.close();
      });
      context.on("page", (openedPage) => {
        if (openedPage !== activePage) void openedPage.close().catch(() => undefined);
      });
      activePage.on("pageerror", (error) => {
        if (error.name === "WebWatchBlockedFeatureError") return;
        if (runtimeErrors.length < MAX_RUNTIME_ERRORS) {
          runtimeErrors.push({ message: error.message });
        } else {
          state.incompleteReasons.add(`Browser runtime error limit reached (${MAX_RUNTIME_ERRORS}).`);
        }
      });

      try {
        const response = await activePage.goto(url.href, { waitUntil: "domcontentloaded", timeout: timeoutMs });
        finalUrl = normalizeReportedUrl(activePage.url());
        statusCode = response?.status();
        if (settleMs > 0) await activePage.waitForTimeout(settleMs);
      } catch (error) {
        navigationFailed = true;
        state.incompleteReasons.add(error instanceof Error && error.name === "TimeoutError"
          ? `Browser navigation timed out after ${timeoutMs} ms.`
          : "Browser navigation did not complete.");
        finalUrl = normalizeReportedUrl(activePage.url());
      }
    } finally {
      if (context !== undefined) await context.close().catch(() => undefined);
      await browser.close().catch(() => undefined);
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

function asBrowserRoute(route: Route, page: Page): BrowserRoute {
  const request = route.request();
  return {
    request: () => ({
      url: () => request.url(),
      method: () => request.method(),
      isMainFrameNavigation: () => {
        if (!request.isNavigationRequest()) return false;
        try {
          return request.frame() === page.mainFrame();
        } catch {
          return false;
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
  url.hash = "";
  return url;
}

function normalizeReportedUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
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
  options: { timeoutMs: number; maxResponseBytes: number },
) {
  const { fetchHttpResponse } = await import("@webwatch/core");
  return fetchHttpResponse(url, options);
}
