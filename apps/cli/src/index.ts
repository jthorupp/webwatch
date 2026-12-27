#!/usr/bin/env node

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseCommand, version } from "@webwatch/core";
import { runScanCommand } from "./scan-command.js";

const helpText = `WebWatch ${version}

Usage:
  webwatch <command> [options]

Commands:
  init                 Create a minimal webwatch.config.ts
  browser install      Download Chromium for browser checks
  scan <url>           Crawl pages and check HTTP resources
                       [--max-pages <number>] (default: 100)
                       [--concurrency <number>] (default: 4)
                       [--browser] (opt in to browser runtime-error checks)
                       [--format json] (default: human-readable)

Options:
  -h, --help           Show this help
  -v, --version        Show the version`;

async function main(): Promise<void> {
  const result = parseCommand(process.argv.slice(2));
  if ("error" in result) {
    console.error(result.error);
    process.exitCode = 1;
    return;
  }

  switch (result.command.name) {
    case "help":
      console.log(helpText);
      return;
    case "version":
      console.log(`WebWatch ${version}`);
      return;
    case "browser-install": {
      try {
        const { installChromium } = await import("@webwatch/browser-playwright");
        await installChromium();
        console.log("Installed Chromium for WebWatch browser checks.");
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
      return;
    }
    case "init": {
      const configPath = join(process.cwd(), "webwatch.config.ts");
      try {
        await writeFile(configPath, "export default {};\n", { flag: "wx" });
        console.log(`Created ${configPath}`);
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "EEXIST") {
          console.error("webwatch.config.ts already exists; leaving it unchanged.");
        } else {
          throw error;
        }
        process.exitCode = 1;
      }
      return;
    }
    case "scan": {
      const browserOperation = result.command.browser
        ? async (url: string, options: { timeoutMs?: number }) => {
          const [{ PlaywrightBrowserProvider }, core] = await Promise.all([
            import("@webwatch/browser-playwright"),
            import("@webwatch/core"),
          ]);
          return core.runBrowserChecks(
            new PlaywrightBrowserProvider(),
            [core.runtimeErrorsCheck],
            url,
            options,
          );
        }
        : undefined;
      process.exitCode = await runScanCommand(result.command.url, {
        maxPages: result.command.maxPages,
        concurrency: result.command.concurrency,
      }, result.command.format, {
        stdout: (message) => console.log(message),
        stderr: (message) => console.error(message),
      }, undefined, result.command.browser ?? false, browserOperation);
    }
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
