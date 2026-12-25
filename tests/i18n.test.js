"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const I18n = require("../src/i18n.js");

const en = I18n.STRINGS.en;
const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join(",");

for (const lang of I18n.LANGS) {
  test(`${lang} has every English key with the same placeholders`, () => {
    const dict = I18n.STRINGS[lang];
    for (const key of Object.keys(en)) {
      assert.ok(key in dict, `${lang} missing ${key}`);
      assert.equal(vars(dict[key]), vars(en[key]), `${lang} ${key} placeholders`);
    }
    assert.deepEqual(Object.keys(dict).filter((k) => !(k in en)), [], `${lang} has unknown keys`);
  });
}

test("t() switches language, interpolates and falls back", () => {
  I18n.setLang("hu");
  assert.equal(I18n.t("nav.plan"), "Vágásterv");
  assert.equal(I18n.t("plan.sheetOf", { i: 2, n: 5 }), "2. tábla / 5");
  I18n.setLang("de");
  assert.equal(I18n.t("pn.door"), "Tür");
  I18n.setLang("xx");
  assert.equal(I18n.lang(), "en");
  assert.equal(I18n.t("no.such.key"), "no.such.key");
});

test("detect() prefers stored, then browser language, then English", () => {
  assert.equal(I18n.detect("ro", ["de-DE"]), "ro");
  assert.equal(I18n.detect(null, ["fr-FR", "de-AT"]), "de");
  assert.equal(I18n.detect(null, ["fr-FR"]), "en");
});

test("wording: no 'furnitures', parts page names the menu item", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../src/i18n.js"), "utf8");
  assert.doesNotMatch(src, /furnitures/i);
  const values = (key) => [...src.matchAll(new RegExp(`"${key.replace(".", "\\.")}": "([^"]*)"`, "g"))].map((m) => m[1]);
  const menu = values("nav.kitchen");
  const hint = values("parts.generatedRows");
  assert.equal(menu.length, 4);
  assert.equal(hint.length, 4);
  menu.forEach((name, n) => assert.ok(hint[n].includes(name), `${hint[n]} should name ${name}`));
});
