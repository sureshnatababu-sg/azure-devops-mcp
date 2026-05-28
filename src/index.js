import "dotenv/config";
import express from "express";
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { registerTools } from "./tools.js";
import { createAdoContext } from "./ado.js";

const PORT = process.env.PORT || 3000;
const DEFAULT_ORG_URL = process.env.AZURE_DEVOPS_ORG_URL || "";

const app = express();
app.use(express.json({ limit: "4mb" }));

function extractCreds(req) {
  const authHeader = req.header("authorization") || "";
  const pat =
    (authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "") ||
    req.header("x-azure-devops-pat") ||
    "";
  const orgUrl = req.header("x-azure-devops-org-url") || DEFAULT_ORG_URL;
  return { pat, orgUrl };
}

const transports = new Map();

function createServer(ctx) {
  const server = new McpServer(
    { name: "azure-devops-mcp", version: "0.1.0" },
    { capabilities: { tools: {} } }
  );
  registerTools(server, ctx);
  return server;
}

app.post("/mcp", async (req, res) => {
  const sessionId = req.header("mcp-session-id");
  let transport = sessionId ? transports.get(sessionId) : undefined;

  if (!transport) {
    if (!isInitializeRequest(req.body)) {
      return res.status(400).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message:
            "No active session. First POST a JSON-RPC 'initialize' to /mcp; the response's 'mcp-session-id' header must be echoed back on every subsequent request.",
        },
        id: req.body?.id ?? null,
        receivedSessionId: req.header("mcp-session-id") ?? null,
      });
    }

    const { pat, orgUrl } = extractCreds(req);
    let ctx;
    try {
      ctx = createAdoContext({ pat, orgUrl });
    } catch (err) {
      return res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: err.message },
        id: req.body?.id ?? null,
      });
    }

    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => transports.set(id, transport),
    });
    transport.onclose = () => {
      if (transport.sessionId) transports.delete(transport.sessionId);
    };

    const server = createServer(ctx);
    await server.connect(transport);
  }

  await transport.handleRequest(req, res, req.body);
});

const sessionHandler = async (req, res) => {
  const sessionId = req.header("mcp-session-id");
  const transport = sessionId ? transports.get(sessionId) : undefined;
  if (!transport) {
    return res.status(400).json({
      error: "Invalid or missing session ID",
      hint: "First POST a JSON-RPC 'initialize' to /mcp with headers: Content-Type: application/json, Accept: application/json, text/event-stream, Authorization: Bearer <PAT>, X-Azure-DevOps-Org-Url: <url>. The response's 'mcp-session-id' header is your session — send it back on every subsequent request as the 'mcp-session-id' request header.",
      receivedSessionId: sessionId ?? null,
    });
  }
  await transport.handleRequest(req, res);
};

app.get("/mcp", sessionHandler);
app.delete("/mcp", sessionHandler);

app.get("/health", (_req, res) => res.json({ status: "ok", service: "azure-devops-mcp" }));

app.get("/", (_req, res) =>
  res.json({
    name: "azure-devops-mcp",
    transport: "Streamable HTTP",
    endpoint: "/mcp",
    health: "/health",
    auth: {
      pat: "Authorization: Bearer <AZURE_DEVOPS_PAT>  (or X-Azure-DevOps-PAT)",
      org: "X-Azure-DevOps-Org-Url: https://dev.azure.com/<org>  (defaults to AZURE_DEVOPS_ORG_URL env)",
    },
    docs: "https://modelcontextprotocol.io",
  })
);

app.listen(PORT, () => {
  console.log(`azure-devops-mcp listening on :${PORT} (MCP endpoint: /mcp)`);
});
