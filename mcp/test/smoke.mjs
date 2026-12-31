// Starts the Worker locally (wrangler dev) and calls every tool as a client would.
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import Share from "../../src/share.js";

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

  // the unit from the request: doors above, drawers below, handles in the middle, 21 mm boards, legs 80-120 mm
  const link = await call("cutlist_build_furniture", {
    units: [{ type: "tall", name: "Szekrény", width: 800, height: 2000, depth: 550, doors: 3, drawers: 2, drawer_position: "bottom", leg_min: 80, leg_max: 120, handle_position: "middle" }],
    boards: [{ id: "carcass", thickness: 21 }, { id: "front", thickness: 21 }],
  });
  assert.ok(!link.isError, link.data);
  assert.match(link.data.open_in_app, /^https:\/\/cutlist-44l\.pages\.dev\/#p=[\w-]+$/);
  const shared = await Share.fromHash(new URL(link.data.open_in_app).hash);
  const c = shared.cabinets[0];
  assert.deepEqual([c.name, c.doors, c.drawers, c.drawerPos, c.legHeight, c.legMin, c.legMax], ["Szekrény", 3, 2, "bottom", 100, 80, 120]);
  assert.deepEqual(shared.boards.map((b) => [b.id, b.thickness]), [["carcass", 21], ["front", 21]]);
  assert.equal(link.data.parts.find((p) => p.name.endsWith("Door")).length, 1597);
  assert.equal(c.handleTop, 734.5); // (1597 - 128) / 2
  assert.ok(link.data.warnings.some((w) => /upright divider/.test(w)) && !link.data.warnings.some((w) => /leg range/.test(w)));

  const tooMany = await call("cutlist_optimize", { parts: [{ name: "a", length: 100, width: 100, qty: 500 }, { name: "b", length: 100, width: 100, qty: 1 }] });
  assert.ok(tooMany.isError && /limit is 500/.test(tooMany.data), "the piece limit must apply");
  const noBoard = await call("cutlist_optimize", { parts: [{ name: "a", length: 100, width: 100, board: "oak" }] });
  assert.ok(noBoard.isError && /Unknown board/.test(noBoard.data), "an unknown board must be reported");

  await client.close();
  console.log("Smoke test passed");
  if (process.env.PRINT_LINK) console.log(link.data.open_in_app);
} finally {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(worker.pid), "/t", "/f"]);
  else process.kill(-worker.pid);
}
