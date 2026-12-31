// Starts the Worker locally (wrangler dev) and calls every tool as a client would.
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const PORT = 8799;
const base = `http://127.0.0.1:${PORT}`;
const worker = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--var", "MCP_KEY:smoke-key"], {
  stdio: "ignore",
  shell: process.platform === "win32",
  detached: process.platform !== "win32",
});

try {
  for (let i = 0; ; i++) {
    try {
      await fetch(base);
      break;
    } catch {
      if (i > 120) throw new Error("wrangler dev did not start");
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  assert.equal((await fetch(`${base}/mcp`, { method: "POST" })).status, 404, "no key must be refused");
  assert.equal((await fetch(`${base}/mcp/wrong`, { method: "POST" })).status, 404, "a wrong key must be refused");

  const client = new Client({ name: "smoke-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/smoke-key`)));
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    return { isError: r.isError, data: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
  };

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["cutlist_build_furniture", "cutlist_list_furniture", "cutlist_optimize"]);

  const opt = await call("cutlist_optimize", { parts: [{ name: "Side", length: 720, width: 560, qty: 4 }], include_layout: true });
  assert.ok(!opt.isError, opt.data);
  assert.equal(opt.data.plans[0].sheet_count, 1);
  assert.equal(opt.data.plans[0].sheets[0].pieces.length, 4);

  const list = await call("cutlist_list_furniture", {});
  assert.ok(list.data.furniture.some((f) => f.type === "wardrobe"));

  for (const f of list.data.furniture) {
    const r = await call("cutlist_build_furniture", { units: [{ type: f.type }] });
    assert.ok(!r.isError, `${f.type}: ${r.data}`);
    assert.ok(r.data.parts.length && r.data.plans.length, `${f.type}: empty result`);
    assert.deepEqual(r.data.plans.flatMap((p) => p.unplaced), [], `${f.type}: unplaced parts`);
  }

  const tooMany = await call("cutlist_optimize", { parts: [{ name: "a", length: 100, width: 100, qty: 500 }, { name: "b", length: 100, width: 100, qty: 1 }] });
  assert.ok(tooMany.isError && /limit is 500/.test(tooMany.data), "the piece limit must apply");
  const noBoard = await call("cutlist_optimize", { parts: [{ name: "a", length: 100, width: 100, board: "oak" }] });
  assert.ok(noBoard.isError && /Unknown board/.test(noBoard.data), "an unknown board must be reported");

  await client.close();
  console.log("Smoke test passed");
} finally {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(worker.pid), "/t", "/f"]);
  else process.kill(-worker.pid);
}
