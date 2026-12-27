import assert from "node:assert/strict";
import { request } from "node:http";
import test from "node:test";
import { startBrowserEgressGuard } from "../src/egress-guard.js";

test("deny-only browser proxy rejects direct HTTP egress", async () => {
  const guard = await startBrowserEgressGuard();
  try {
    const response = await new Promise<{ statusCode: number | undefined }>((resolve, reject) => {
      const proxy = new URL(guard.proxyServer);
      const outgoing = request({
        host: proxy.hostname,
        port: Number(proxy.port),
        path: "http://127.0.0.1:9/private",
        method: "GET",
      }, (incoming) => {
        incoming.resume();
        incoming.once("end", () => resolve({ statusCode: incoming.statusCode }));
      });
      outgoing.once("error", reject);
      outgoing.end();
    });
    assert.equal(response.statusCode, 403);
  } finally {
    await guard.close();
  }
});

