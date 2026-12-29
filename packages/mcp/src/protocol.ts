// The part of the Model Context Protocol this server speaks: the lifecycle, ping, and tools. Written out here
// rather than taken from an SDK, which would bring an HTTP server and its dependencies into a workspace that
// installs every package once. Messages are JSON-RPC 2.0; over stdio each is one line.

/** The revisions of the protocol this server answers, the latest first. */
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  /** A JSON Schema of the arguments. */
  inputSchema: Record<string, unknown>;
  /** What a client may tell the person about the tool before it is called. */
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  /** Answers the call. A thrown `ToolError` is answered as the tool's own failure, anything else as an internal error. */
  call: (args: Record<string, unknown>) => Promise<unknown>;
}

/** A failure the caller can act on: a wrong argument, an article that is not there. Its message is shown to the model. */
export class ToolError extends Error {}

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: unknown;
}

type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: string | number | null; result: unknown }
  | { jsonrpc: "2.0"; id: string | number | null; error: { code: number; message: string; data?: unknown } };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface McpServerOptions {
  name: string;
  version: string;
  /** Told to the client once, at the start. */
  instructions: string;
  tools: ToolDefinition[];
  /** Where failures that are not the caller's are noted: never standard output, which carries the protocol. */
  log?: (message: string) => void;
}

/** Answers the messages of one client. Holds no state but whether the client has introduced itself. */
export class McpServer {
  readonly #options: McpServerOptions;
  #initialized = false;

  constructor(options: McpServerOptions) {
    this.#options = options;
  }

  /** Answers one line of input. Null when the line asks for no answer: a notification, or a response. */
  async handleLine(line: string): Promise<string | null> {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: PARSE_ERROR, message: "not JSON" } } satisfies JsonRpcResponse);
    }
    const answer = await this.handle(message);
    return answer === null ? null : JSON.stringify(answer);
  }

  async handle(message: unknown): Promise<JsonRpcResponse | null> {
    if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      // A response to a request of ours would look like this; this server sends none, so there is nothing to do with it.
      if (isRecord(message) && message.method === undefined && ("result" in message || "error" in message)) return null;
      return { jsonrpc: "2.0", id: null, error: { code: INVALID_REQUEST, message: "not a JSON-RPC 2.0 request" } };
    }
    const request = message as unknown as JsonRpcRequest;
    // A notification has no id and gets no answer, whatever it says.
    if (request.id === undefined) {
      if (request.method === "notifications/initialized") this.#initialized = true;
      return null;
    }
    const id = request.id;
    const fail = (code: number, text: string, data?: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, error: { code, message: text, ...(data === undefined ? {} : { data }) } });
    const ok = (result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });

    switch (request.method) {
      case "initialize": {
        const asked = isRecord(request.params) ? request.params.protocolVersion : undefined;
        // The client's revision when this server speaks it, otherwise the latest one it does.
        const protocolVersion = PROTOCOL_VERSIONS.find((version) => version === asked) ?? PROTOCOL_VERSIONS[0];
        return ok({
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: this.#options.name, version: this.#options.version },
          instructions: this.#options.instructions,
        });
      }
      case "ping":
        return ok({});
      case "tools/list":
        return ok({
          tools: this.#options.tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
        });
      case "tools/call": {
        const params = isRecord(request.params) ? request.params : {};
        const tool = this.#options.tools.find((candidate) => candidate.name === params.name);
        if (!tool) return fail(INVALID_PARAMS, `unknown tool: ${String(params.name)}`);
        if (params.arguments !== undefined && !isRecord(params.arguments)) return fail(INVALID_PARAMS, "arguments must be an object");
        try {
          const result = await tool.call(params.arguments ?? {});
          return ok({ content: [{ type: "text", text: JSON.stringify(result) }], isError: false });
        } catch (error) {
          if (error instanceof ToolError) return ok({ content: [{ type: "text", text: error.message }], isError: true });
          // What went wrong inside is not the model's business, and may hold an address or a path.
          this.#options.log?.(`tool ${tool.name} failed: ${String(error)}`);
          return ok({ content: [{ type: "text", text: "The tool failed. The server's log has the reason." }], isError: true });
        }
      }
      default:
        return fail(METHOD_NOT_FOUND, `unknown method: ${request.method}`);
    }
  }

  /** True once the client said it is ready. Nothing depends on it: a client that skips the notice is still answered. */
  get initialized(): boolean {
    return this.#initialized;
  }
}
