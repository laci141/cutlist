/*
 * App version (CalVer YYYY.MM.DD.N) and the changelog reader.
 * The version belongs to the newest CHANGELOG.md heading:
 *   "## 2026-12-23"     -> 2026.12.23.1
 *   "## 2026-12-23 (4)" -> 2026.12.23.4
 * tests/version.test.js fails when the two differ. CI tags and releases it.
 * Works as a browser global (window.AppVersion) and as a CommonJS module.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AppVersion = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = "2026.12.25.1";

  /** CHANGELOG.md text -> [{ version, date, body, groups: [{ name, items }] }], newest first. */
  function parseChangelog(text) {
    const out = [];
    let group = null;
    for (const line of String(text).split(/\r?\n/)) {
      const head = line.match(/^## (\d{4})-(\d{2})-(\d{2})(?: \((\d+)\))?\s*$/);
      if (head) {
        const [, y, m, d, n] = head;
        out.push({ version: `${y}.${m}.${d}.${n || 1}`, date: `${y}-${m}-${d}`, body: "", groups: [] });
        group = null;
        continue;
      }
      const entry = out[out.length - 1];
      if (!entry) continue;
      entry.body += line + "\n";
      if (line.startsWith("### ")) entry.groups.push((group = { name: line.slice(4).trim(), items: [] }));
      else if (group && line.startsWith("- ")) group.items.push(line.slice(2).trim());
      else if (group && group.items.length && line.trim()) group.items[group.items.length - 1] += " " + line.trim();
    }
    for (const e of out) e.body = e.body.trim();
    return out;
  }

  return { VERSION, parseChangelog };
});
