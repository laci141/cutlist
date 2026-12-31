"use strict";
// The MCP server copies the app's project defaults (app.js needs a DOM); this keeps them equal.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const app = read("src/app.js");
const mcp = read("mcp/src/defaults.ts");

const boards = (text) =>
  Object.fromEntries(
    [...text.matchAll(/id: "(\w+)",[^{}]*?length: (\d+), width: (\d+), thickness: (\d+), grain: (true|false)([^{}]*?)\}/g)].map((m) => [
      m[1],
      [m[2], m[3], m[4], m[5], (m[6].match(/trim: (\d+)/) || [])[1]],
    ]),
  );

test("MCP default boards match the app", () => {
  const mine = boards(mcp);
  const theirs = boards(app);
  assert.deepEqual(Object.keys(mine).sort(), ["back", "carcass", "drawer16", "front", "worktop"]);
  for (const id of Object.keys(mine)) assert.deepEqual(mine[id], theirs[id], id);
});

test("MCP default settings match the app", () => {
  const block = mcp.match(/SETTINGS = \{([^}]*)\}/)[1];
  const defaults = app.match(/function defaultState\(\)[\s\S]*?settings: \{([^}]*)\}/)[1];
  const pairs = [...block.matchAll(/(\w+): (\d+)/g)];
  assert.equal(pairs.length, 7);
  for (const [, key, value] of pairs) assert.match(defaults, new RegExp(`\\b${key}: ${value},`), key);
});
