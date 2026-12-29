import { createApi, type Fetch } from "@smarternews/client";
import type { McpConfig } from "./config.ts";
import { McpServer } from "./protocol.ts";
import { buildTools, INSTRUCTIONS } from "./tools.ts";

export * from "./config.ts";
export * from "./protocol.ts";
export * from "./tools.ts";

/** The MCP server over the API of a smarternews server. `fetchImpl` replaces the network in tests. */
export function createMcpServer(config: McpConfig, options: { version: string; fetchImpl?: Fetch; log?: (message: string) => void }): McpServer {
  const api = createApi({
    baseUrl: config.baseUrl,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    getToken: () => config.token,
    onUnauthorized: () => {},
  });
  return new McpServer({
    name: "smarternews",
    version: options.version,
    instructions: INSTRUCTIONS,
    tools: buildTools(api, { allowWrite: config.allowWrite }),
    ...(options.log ? { log: options.log } : {}),
  });
}
