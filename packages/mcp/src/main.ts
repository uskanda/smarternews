#!/usr/bin/env node
// The MCP server of smarternews over standard input and output: `node packages/mcp/src/main.ts [--allow-write]`.
// Standard output carries the protocol and nothing else; what a person should see goes to standard error.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createMcpServer, McpConfigError, readConfig } from "./index.ts";

const log = (message: string) => void process.stderr.write(`smarternews-mcp: ${message}\n`);

try {
  const config = readConfig(process.argv.slice(2), process.env, homedir());
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")) as { version: string };
  const server = createMcpServer(config, { version, log });
  // The token is never logged; the address is the person's own.
  log(`serving ${config.baseUrl} (${config.allowWrite ? "reading, and marking read or starred" : "read-only"})`);
  // One message a line, answered in the order they came.
  let tail: Promise<void> = Promise.resolve();
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (line.trim().length === 0) continue;
    tail = tail.then(async () => {
      const answer = await server.handleLine(line);
      if (answer !== null) process.stdout.write(`${answer}\n`);
    });
  }
  await tail;
} catch (error) {
  log(error instanceof McpConfigError ? error.message : `stopped: ${String(error)}`);
  process.exitCode = 1;
}
