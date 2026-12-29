import { existsSync, readFileSync } from "node:fs";
import { resolvePaths } from "@smarternews/core";

export class McpConfigError extends Error {}

export interface McpConfig {
  /** Where the smarternews server answers. */
  baseUrl: string;
  token: string;
  /** False unless asked for: the tools then only read. */
  allowWrite: boolean;
}

/** The address a server listens at when its configuration says nothing else. */
export const DEFAULT_URL = "http://127.0.0.1:8787";

/**
 * Where the server is and the token to use, from the environment: `SMARTERNEWS_URL`, and `SMARTERNEWS_TOKEN` or,
 * without it, the token file of a server on this machine. Writing is allowed only by the argument `--allow-write`.
 */
export function readConfig(args: string[], env: Record<string, string | undefined>, home: string, readFile: (path: string) => string | null = readTokenFile): McpConfig {
  const unknown = args.filter((arg) => arg !== "--allow-write");
  if (unknown.length > 0) throw new McpConfigError(`unknown argument: ${unknown[0]}. The only argument is --allow-write.`);
  const baseUrl = (env.SMARTERNEWS_URL ?? "").trim() || DEFAULT_URL;
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new McpConfigError("SMARTERNEWS_URL is not a URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new McpConfigError("SMARTERNEWS_URL must start with http:// or https://");
  const token = (env.SMARTERNEWS_TOKEN ?? "").trim() || (readFile(resolvePaths(env, home).apiTokenFile) ?? "").trim();
  if (token.length === 0) throw new McpConfigError("no API token: set SMARTERNEWS_TOKEN to the output of `smarternews token api`");
  return { baseUrl: baseUrl.replace(/\/+$/, ""), token, allowWrite: args.includes("--allow-write") };
}

function readTokenFile(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}
