"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { VERSION, parseChangelog } = require("../src/version.js");

const changelog = fs.readFileSync(path.join(__dirname, "../CHANGELOG.md"), "utf8");

test("the app version is the newest changelog entry", () => {
  assert.equal(VERSION, parseChangelog(changelog)[0].version);
});

test("every changelog heading gives one version, newest first, each with text", () => {
  const list = parseChangelog(changelog);
  assert.equal(list.length, (changelog.match(/^## /gm) || []).length, "a heading has a wrong format");
  const key = (v) => v.split(".").map((n) => n.padStart(4, "0")).join(".");
  for (let i = 1; i < list.length; i++) assert.ok(key(list[i - 1].version) > key(list[i].version), `${list[i - 1].version} before ${list[i].version}`);
  for (const e of list) assert.ok(e.groups.length && e.groups.every((g) => g.items.length), `${e.version} is empty`);
});

test("parseChangelog reads headings, groups, wrapped lines and CRLF", () => {
  const list = parseChangelog("# Changelog\r\n\r\n## 2026-01-02 (12)\r\n\r\n### Added\r\n- One\r\n  more.\r\n- Two\r\n\r\n## 2026-01-02\r\n\r\n### Fixed\r\n- Three\r\n");
  assert.deepEqual(list.map((e) => [e.version, e.groups]), [
    ["2026.01.02.12", [{ name: "Added", items: ["One more.", "Two"] }]],
    ["2026.01.02.1", [{ name: "Fixed", items: ["Three"] }]],
  ]);
});
