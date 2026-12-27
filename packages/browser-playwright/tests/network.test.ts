import assert from "node:assert/strict";
import test from "node:test";
import {
  createBrowserNetworkState,
  createSafeRequestHandler,
  type BrowserRequest,
  type BrowserRoute,
} from "../src/network.js";

function response(statusCode = 200, body = Buffer.from("asset")) {
  return {
    statusCode,
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(body.byteLength),
      connection: "close",
      "set-cookie": ["private=discarded"],
      location: "https://cdn.example.net/next",
    },
    body: body.toString("utf8"),
    bodyBytes: body,
  };
}

function makeRoute(url: string, method = "GET", mainFrameNavigation = false) {
  const result: {
    fulfilled?: { status: number; headers: Record<string, string>; body: Buffer };
    aborted?: boolean;
  } = {};
  const request: BrowserRequest = {
    url: () => url,
    method: () => method,
    isMainFrameNavigation: () => mainFrameNavigation,
  };
  const route: BrowserRoute = {
    request: () => request,
    fulfill: async (value) => { result.fulfilled = value; },
    abort: async () => { result.aborted = true; },
  };
  return { route, result };
}

test("allows validated cross-origin resources and filters unsafe response headers", async () => {
  let fetchedUrl = "";
  const state = createBrowserNetworkState();
  const handle = createSafeRequestHandler("https://example.com", {}, state, async (url) => {
    fetchedUrl = url;
    return response();
  });
  const { route, result } = makeRoute("https://cdn.example.net/image.bin");

  await handle(route);

  assert.equal(fetchedUrl, "https://cdn.example.net/image.bin");
  assert.equal(result.fulfilled?.status, 200);
  assert.equal(result.fulfilled?.body.toString(), "asset");
  assert.equal(result.fulfilled?.headers.connection, undefined);
  assert.equal(result.fulfilled?.headers["set-cookie"], undefined);
  assert.equal(result.fulfilled?.headers["content-length"], "5");
  assert.equal(result.aborted, undefined);
});

test("blocks cross-origin top-level navigation before fetching it", async () => {
  let fetchCount = 0;
  const state = createBrowserNetworkState();
  const handle = createSafeRequestHandler("https://example.com", {}, state, async () => {
    fetchCount += 1;
    return response();
  });
  const { route, result } = makeRoute("https://other.example/", "GET", true);

  await handle(route);

  assert.equal(fetchCount, 0);
  assert.equal(result.aborted, true);
  assert.deepEqual([...state.incompleteReasons], ["Cross-origin browser navigation was blocked."]);
});

test("blocks private destinations rejected by the safe fetcher and unsupported methods", async () => {
  const state = createBrowserNetworkState();
  const handle = createSafeRequestHandler("https://example.com", {}, state, async () => {
    throw new Error("Blocked non-public network destination: private.example");
  });
  const blockedDestination = makeRoute("https://private.example/resource");
  const blockedMethod = makeRoute("https://example.com/form", "POST");

  await handle(blockedDestination.route);
  await handle(blockedMethod.route);

  assert.equal(blockedDestination.result.aborted, true);
  assert.equal(blockedMethod.result.aborted, true);
  assert.deepEqual([...state.incompleteReasons], [
    "Browser request was blocked: Blocked non-public network destination: private.example",
    "Browser blocked unsupported POST request.",
  ]);
});

test("stops requests when page-wide request and byte budgets are reached", async () => {
  let fetchCount = 0;
  const state = createBrowserNetworkState();
  const handle = createSafeRequestHandler("https://example.com", {
    maxRequests: 1,
    maxTotalResponseBytes: 4,
  }, state, async () => {
    fetchCount += 1;
    return response(200, Buffer.from("large"));
  });
  const first = makeRoute("https://example.com/first");
  const second = makeRoute("https://example.com/second");

  await handle(first.route);
  await handle(second.route);

  assert.equal(fetchCount, 1);
  assert.equal(first.result.aborted, true, "the first response exceeded the page-wide byte budget");
  assert.equal(second.result.aborted, true, "the next request exceeded the request budget");
  assert.deepEqual([...state.incompleteReasons], [
    "Browser response byte limit reached (4 bytes).",
    "Browser request limit reached (1).",
  ]);
});
