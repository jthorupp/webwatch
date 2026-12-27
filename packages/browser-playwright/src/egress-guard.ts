import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const BLOCKED_RESPONSE = "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";

export interface BrowserEgressGuard {
  proxyServer: string;
  close(): Promise<void>;
}

/** A deny-only proxy catches browser traffic that does not go through Playwright routing. */
export async function startBrowserEgressGuard(): Promise<BrowserEgressGuard> {
  const server = createServer((_request, response) => {
    response.writeHead(403, { connection: "close", "content-length": "0" });
    response.end();
  });
  server.on("connect", (_request, socket) => socket.end(BLOCKED_RESPONSE));
  server.on("upgrade", (_request, socket) => socket.end(BLOCKED_RESPONSE));

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address() as AddressInfo;

  return {
    proxyServer: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      });
    },
  };
}
