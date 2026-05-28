# azure-devops-mcp

Read-only MCP server exposing Azure DevOps over **Streamable HTTP**. Drop the deployed URL into any MCP client (Claude Desktop, Claude Code, MCP Inspector, etc.).

## Tools (work items, read-only)

- `query_work_items` — run a WIQL query
- `get_work_item` — fetch a single work item by ID
- `get_work_items_batch` — fetch up to 200 work items by ID
- `list_work_item_types` — list types defined in a project
- `get_work_item_comments` — fetch comments on a work item

## Auth model — per-request PAT

The server is **stateless on credentials**: every MCP client sends its own Azure DevOps PAT on each request. Nothing sensitive lives on the server.

Required headers from the client:

| Header | Required | Notes |
|---|---|---|
| `Authorization: Bearer <PAT>` | yes | The Azure DevOps Personal Access Token. `X-Azure-DevOps-PAT: <PAT>` is accepted as an alternative. |
| `X-Azure-DevOps-Org-Url: https://dev.azure.com/<org>` | conditional | Required unless the server has a default `AZURE_DEVOPS_ORG_URL` env var. Header takes precedence if both are set. |

Server-side env (all optional):

| Var | Notes |
|---|---|
| `AZURE_DEVOPS_ORG_URL` | Fallback org URL if the client doesn't send `X-Azure-DevOps-Org-Url`. |
| `PORT` | Defaults to `3000`. |

### Generate a PAT

User settings → Personal access tokens → New token. Scopes: Code (Read), Work Items (Read), Build (Read), Release (Read), Project and Team (Read), Wiki (Read).

## Run locally

```bash
npm install
cp .env.example .env   # then edit
npm start
```

Then point MCP Inspector at `http://localhost:3000/mcp`:

```bash
npx @modelcontextprotocol/inspector
```

## Deploy publicly

### Render (recommended, free tier)

1. Push this directory to a GitHub repo.
2. In Render: **New → Blueprint**, point at the repo. Render reads `render.yaml`.
3. Set the secret env vars (`AZURE_DEVOPS_ORG_URL`, `AZURE_DEVOPS_PAT`, optional `MCP_PUBLIC_TOKEN`) in the Render dashboard.
4. Deploy. Your public URL: `https://azure-devops-mcp-xxxx.onrender.com/mcp`.

### Railway

1. Push to GitHub.
2. Railway: **New Project → Deploy from GitHub repo**.
3. Add env vars in the Variables tab. Railway auto-detects Node + `npm start`.

## Testing in Postman

The MCP Streamable HTTP transport is **session-based** — every call after the first must carry a session ID header. If you skip step 2 below you will get `Invalid or missing session ID`.

**Common headers for every request** (set them once on the collection):

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `Accept` | `application/json, text/event-stream` |
| `Authorization` | `Bearer <your-ADO-PAT>` |
| `X-Azure-DevOps-Org-Url` | `https://dev.azure.com/<your-org>` (skip if server has a default) |

### Step 1 — Initialize (POST `/mcp`)

Body:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "protocolVersion": "2024-11-05",
    "capabilities": {},
    "clientInfo": { "name": "postman", "version": "1.0" }
  }
}
```

In the **response headers** you'll see `mcp-session-id: <uuid>`. **Copy that value.**

### Step 2 — Send `initialized` notification (POST `/mcp`)

Add header: `mcp-session-id: <uuid from step 1>`

Body:
```json
{ "jsonrpc": "2.0", "method": "notifications/initialized" }
```

You'll get a 202 with no body. That's expected.

### Step 3 — List tools (POST `/mcp`)

Same `mcp-session-id` header. Body:
```json
{ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }
```

### Step 4 — Call a tool (POST `/mcp`)

Same `mcp-session-id` header. Body:
```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "query_work_items",
    "arguments": {
      "wiql": "SELECT [System.Id], [System.Title] FROM WorkItems WHERE [System.WorkItemType] = 'Bug' AND [System.State] <> 'Closed'",
      "project": "YourProjectName",
      "top": 25
    }
  }
}
```

Responses come back as `text/event-stream`. Look for the line starting with `data: ` — the JSON-RPC response is everything after `data: `.

### Tips

- **Postman doesn't auto-pin the session.** After step 1, manually paste the `mcp-session-id` value from response headers into a collection variable, then reference `{{mcp-session-id}}` in every subsequent request header.
- Starting a new initialize call creates a **new** session — the old session ID is dead. Don't mix.
- If you see `Invalid or missing session ID` on a GET or DELETE, you tried to use a session header before initializing one.

## Connect a client

**Claude Desktop / Claude Code** `mcp.json`:

```json
{
  "mcpServers": {
    "azure-devops": {
      "url": "https://your-app.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_AZURE_DEVOPS_PAT",
        "X-Azure-DevOps-Org-Url": "https://dev.azure.com/your-org"
      }
    }
  }
}
```

Omit `X-Azure-DevOps-Org-Url` if the server has a default `AZURE_DEVOPS_ORG_URL` env.

## Notes

- **Free-tier sleep**: Render free instances spin down after ~15 min of inactivity; the first call after sleep takes ~30s.
- **No server-side secrets**: PAT travels per-request in the Authorization header. Each client is scoped to their own ADO permissions.
- **HTTPS only in production**: PATs are bearer secrets — only ever send them over TLS (Render gives you HTTPS by default).
- **Read-only**: All tools are non-mutating. PATs should be scoped read-only as well.
