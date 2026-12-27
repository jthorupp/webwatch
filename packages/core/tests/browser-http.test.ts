import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo, LookupFunction } from "node:net";
import test from "node:test";
import { ResponseSizeLimitError, fetchHttpResponseWithNetwork } from "../src/crawler/http.js";

async function startServer(handler: (path: string, response: import("node:http").ServerResponse) => void) {
  const server = createServer((request, response) => handler(request.url ?? "/", response));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { server, port: (server.address() as AddressInfo).port };
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error === undefined ? resolve() : reject(error)));
  });
}

function safeNetwork(destination = "93.184.216.34") {
  let resolutions = 0;
  const lookup = ((
    _hostname: string,
    options: { all?: boolean },
    callback: (...args: unknown[]) => void,
  ) => {
    if (options.all) callback(null, [{ address: "127.0.0.1", family: 4 }]);
    else callback(null, "127.0.0.1", 4);
  }) as LookupFunction;
  return {
    network: {
      resolveHost: async () => {
        resolutions += 1;
        return [{ address: destination, family: 4 as const }];
      },
      lookup,
    },
    get resolutions() { return resolutions; },
  };
}

test("fetches one browser response as bytes and leaves redirects for safe revalidation", async (t) => {
  const { server, port } = await startServer((_path, response) => {
    response.writeHead(302, { location: "https://other.example/next" });
    response.end("unused redirect body");
  });
  t.after(async () => {
    server.closeAllConnections();
    await closeServer(server);
  });
  const network = safeNetwork();

  const response = await fetchHttpResponseWithNetwork(
    `http://example.com:${port}/start`,
    {},
    network.network,
  );

  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.location, "https://other.example/next");
  assert.equal(response.bodyBytes.byteLength, 0);
  assert.equal(network.resolutions, 1, "the redirect target is not fetched by this single-response helper");
});

test("applies response limits and blocks private DNS destinations", async (t) => {
  const { server, port } = await startServer((_path, response) => response.end("this is too large"));
  t.after(async () => {
    server.closeAllConnections();
    await closeServer(server);
  });
  await assert.rejects(
    fetchHttpResponseWithNetwork(`http://example.com:${port}/large`, { maxResponseBytes: 4 }, safeNetwork().network),
    (error: unknown) => error instanceof ResponseSizeLimitError,
  );
  await assert.rejects(
    fetchHttpResponseWithNetwork(`http://private.example:${port}/`, {}, safeNetwork("10.0.0.8").network),
    /Blocked non-public network destination/,
  );
});
