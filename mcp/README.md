# cutlist MCP server

Lets an AI assistant plan cuts and build furniture with the same library as the
web app (`../src/lib.js`). Stateless Cloudflare Worker, Streamable HTTP, nothing
is stored.

## Tools

| Tool | What it does |
|---|---|
| `cutlist_optimize` | cutting plan for a list of rectangular parts |
| `cutlist_list_furniture` | furniture types and their default sizes |
| `cutlist_build_furniture` | parts, hardware, edge banding and cutting plan for furniture |

`cutlist_build_furniture` also returns `open_in_app`: a link that opens the furniture in
the web app, in 3D and editable. The furniture is in the link itself (`src/share.js`).

## Test

```bash
npm ci
```

```bash
npm run typecheck
```

```bash
npm run smoke
```

## Deploy

```bash
npx wrangler login
```

```bash
npx wrangler deploy
```

Set the secret key (at least 32 random characters). Without it the server
answers 404 to everything.

```bash
npx wrangler secret put MCP_KEY
```

The server URL is `https://cutlist-mcp.<your-subdomain>.workers.dev/mcp/<MCP_KEY>`.
Add it in claude.ai under Settings → Connectors → Add custom connector. Treat the
URL like a password.

## Going public

Set the variable `PUBLIC` to `true`; `/mcp` then works without a key. Add a rate
limit first.

## CPU limit

The Workers Free plan allows 10 ms CPU time per request; larger cutting plans
need more (about 25 ms for 50 parts, measured on a development machine). If calls
fail with error 1102, the Workers Paid plan removes that limit.
