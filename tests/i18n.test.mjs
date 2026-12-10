// Translation-key coverage: every key used in the code must exist in BOTH
// en.json and zh-CN.json. Static literals are extracted from the source;
// dynamic families (t(`prefix_${value}`)) are enumerated explicitly below —
// if you add a new dynamic family, list it in DYNAMIC_FAMILIES and this
// test will verify all of its keys.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(path.dirname(import.meta.dirname), ".");
const SRC = path.join(ROOT, "src");
const MESSAGES = path.join(SRC, "i18n", "messages");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

function flatten(obj, prefix = "", out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") flatten(v, key, out);
    else out.add(key);
  }
  return out;
}

const en = JSON.parse(fs.readFileSync(path.join(MESSAGES, "en.json"), "utf8"));
const zh = JSON.parse(fs.readFileSync(path.join(MESSAGES, "zh-CN.json"), "utf8"));
const enKeys = flatten(en);
const zhKeys = flatten(zh);

// Dynamic families: full prefix (namespace included) -> every suffix the
// code can pass at runtime.
const UNIT_VALUES = ["STEM", "BUNCH", "BOX", "PACK", "SHEET", "ROLL", "METER", "BLOCK", "PIECE"];
const DYNAMIC_FAMILIES = {
  "items.category_": ["FLOWER", "SUPPLY"],
  "suppliers.type_": ["FLOWER_MARKET", "SUPPLY_VENDOR", "ONLINE_STORE"],
  "scan.badge_": ["ok", "newItem", "unmatchedItem", "missingFactor", "invalidNumber", "lowConfidence"],
};

const bindingsRe =
  /const\s+([A-Za-z0-9_$]+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:"([^"]*)"|'([^']*)')?\s*\)/g;

function collectIssues() {
  const issues = [];
  for (const file of walk(SRC)) {
    const code = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file).replaceAll("\\", "/");

    // translator bindings in this file: name -> namespaces (a name can be
    // re-bound per component; require the key to exist under ALL of them)
    const byName = new Map();
    for (const m of code.matchAll(bindingsRe)) {
      const name = m[1];
      const ns = m[2] ?? m[3] ?? "";
      if (!byName.has(name)) byName.set(name, new Set());
      byName.get(name).add(ns);
    }

    const check = (name, rawKey, kind) => {
      for (const ns of byName.get(name)) {
        const full = ns ? `${ns}.${rawKey}` : rawKey;
        if (!enKeys.has(full))
          issues.push(`${rel}: ${kind} key "${full}" missing from en.json`);
        if (!zhKeys.has(full))
          issues.push(`${rel}: ${kind} key "${full}" missing from zh-CN.json`);
      }
    };

    for (const [name, namespaces] of byName) {
      const esc = name.replace(/\$/g, "\\$");
      // literal keys: t("...") / t('...')
      for (const m of code.matchAll(new RegExp(`\\b${esc}\\(\\s*"([^"]+)"`, "g")))
        check(name, m[1], "literal");
      for (const m of code.matchAll(new RegExp(`\\b${esc}\\(\\s*'([^']+)'`, "g")))
        check(name, m[1], "literal");
      // template keys: t(`...`) — static ones resolve directly, dynamic
      // ones (prefix_${expr}) must be a known family
      for (const m of code.matchAll(new RegExp(`\\b${esc}\\\`(\\\`|[^\\\`]+)\\\``, "g"))) {
        const tpl = m[1];
        if (!tpl.includes("${")) {
          check(name, tpl, "template");
          continue;
        }
        const prefix = tpl.slice(0, tpl.indexOf("${"));
        const fullPrefix = ([...namespaces][0] ? [...namespaces][0] + "." : "") + prefix;
        const family = DYNAMIC_FAMILIES[fullPrefix];
        if (!family) {
          issues.push(
            `${rel}: dynamic translation "${esc}(\`${prefix}\${...}\`)" is not a known family — add "${fullPrefix}" with its possible suffixes to DYNAMIC_FAMILIES in tests/i18n.test.mjs`
          );
          continue;
        }
        for (const suffix of family) check(name, prefix + suffix, "dynamic");
      }
    }
  }
  return issues;
}

test("both locales contain exactly the same key set", () => {
  const onlyEn = [...enKeys].filter((k) => !zhKeys.has(k));
  const onlyZh = [...zhKeys].filter((k) => !enKeys.has(k));
  assert.deepEqual(onlyEn, [], "keys only in en.json");
  assert.deepEqual(onlyZh, [], "keys only in zh-CN.json");
});

test("the units namespace covers every unit enum value in both locales", () => {
  for (const u of UNIT_VALUES) {
    assert.ok(enKeys.has(`units.${u}`), `units.${u} missing from en.json`);
    assert.ok(zhKeys.has(`units.${u}`), `units.${u} missing from zh-CN.json`);
  }
});

test("every translation key used in the code exists in both locales", () => {
  const issues = collectIssues();
  assert.deepEqual(issues, []);
});
