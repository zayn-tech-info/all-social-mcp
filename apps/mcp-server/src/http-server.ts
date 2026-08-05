import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { parseBearerAuthorization, verifyUserJwt } from "@socialmcp/shared";
import { createToolContext, type ToolContext } from "./lib/context.js";
import { registerSocialMcpTools } from "./tools/register.js";

const maxRequestBytes = 1024 * 1024;

export interface SocialMcpHttpServerOptions {
  jwtSecret?: string;
  createContext?: (userId: string) => ToolContext;
  registerTools?: typeof registerSocialMcpTools;
  onError?: (error: unknown) => void;
}

class HttpRequestError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

function writeJsonRpcError(
  response: ServerResponse,
  status: number,
  code: number,
  message: string
): void {
  if (response.headersSent) {
    return;
  }
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify({
    jsonrpc: "2.0",
    error: { code, message },
    id: null
  }));
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxRequestBytes) {
      throw new HttpRequestError(413, "Request body is too large.");
    }
    chunks.push(buffer);
  }

  if (chunks.length === 0) {
    throw new HttpRequestError(400, "A JSON request body is required.");
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpRequestError(400, "Request body must be valid JSON.");
  }
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: SocialMcpHttpServerOptions
): Promise<void> {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname !== "/mcp") {
    writeJsonRpcError(response, 404, -32004, "Not found.");
    return;
  }

  if (request.method !== "POST") {
    writeJsonRpcError(response, 405, -32000, "Method not allowed.");
    return;
  }

  const token = parseBearerAuthorization(request.headers.authorization);
  if (!token) {
    writeJsonRpcError(response, 401, -32001, "Authentication required.");
    return;
  }

  let userId: string;
  try {
    ({ userId } = await verifyUserJwt(token, { secret: options.jwtSecret }));
  } catch {
    writeJsonRpcError(response, 401, -32001, "Invalid or expired access token.");
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (error instanceof HttpRequestError) {
      writeJsonRpcError(response, error.status, -32700, error.message);
      return;
    }
    throw error;
  }

  const context = options.createContext?.(userId) ?? createToolContext({ userId });
  const server = new McpServer({
    name: "socialmcp",
    version: "0.0.0"
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  let closed = false;

  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    context.close();
    void Promise.allSettled([transport.close(), server.close()]);
  };

  response.once("close", close);

  try {
    (options.registerTools ?? registerSocialMcpTools)(server, context);
    await server.connect(transport);
    await transport.handleRequest(request, response, body);
  } catch (error) {
    options.onError?.(error);
    writeJsonRpcError(response, 500, -32603, "Internal server error.");
    close();
  }
}

export function createSocialMcpHttpServer(
  options: SocialMcpHttpServerOptions = {}
): Server {
  return createServer((request, response) => {
    void handleRequest(request, response, options).catch((error) => {
      options.onError?.(error);
      writeJsonRpcError(response, 500, -32603, "Internal server error.");
    });
  });
}
