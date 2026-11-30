"use strict";

// Arca fork: the user-visible rebrand of the mobile app, applied while Metro bundles.
// Upstream sources and tests stay untouched, so upstream merges stay clean. See ARCA-FORK-MOBILE.md.
// Mirrors scripts/lib/arca-brand.ts on arca/main (desktop/web/server), adapted to Babel and Metro.

const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

/** Applied in order to string literals, template text and JSX text: specific first, general last. */
const RULES = [
  // Deep links: this app answers arcat://; QR codes from the Arca desktop app use arca-desktop://.
  { from: /^t3code(-dev|-preview)?:\/\//, to: "arcat$1://" },
  { from: /^t3code:$/, to: "arca-desktop:" },
  // Links that would send users to T3's site.
  { from: /^https:\/\/t3\.codes$/, to: "https://github.com/minsungp/t3code" },
  // Names. "T3 Tools" and "T3 Chat" stay: factual references to the company and its product.
  { from: /T3 Account/g, to: "Arca account" },
  { from: /T3 account/g, to: "Arca account" },
  { from: /T3 Code/g, to: "Arca" },
  { from: /T3-Code/g, to: "Arca" },
  { from: /T3 Connect/g, to: "Relay" },
  { from: /T3-Connect/g, to: "Relay" },
  { from: /\bT3\b(?![ -]?(?:Chat|Tools))(?=[ ,.!?’'"]|$)/g, to: "Arca" },
];

/** Regex literals in code (deep-link scheme checks). */
const REGEX_RULES = [
  { from: "^t3code(?:-[a-z]+)?:$", to: "^(?:arcat|arca-desktop)(?:-[a-z]+)?:$" },
];

const FORK_NOTICE = "An unofficial fork based on the T3 Code source code.";

function rebrandText(text) {
  // The fork notice names T3 Code on purpose.
  if (text.includes(FORK_NOTICE)) return text;
  let out = text;
  for (const rule of RULES) out = out.replace(rule.from, rule.to);
  return out;
}

const needsRebrand = (text) => rebrandText(text) !== text;

const rebrandDeep = (value) =>
  typeof value === "string"
    ? rebrandText(value)
    : Array.isArray(value)
      ? value.map(rebrandDeep)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rebrandDeep(v)]))
        : value;

const isOwnSource = (filename) =>
  typeof filename === "string" && !filename.split(path.sep).includes("node_modules");

/** Babel plugin. Rewrites only literal text, never identifiers or property names. */
function babelPlugin({ types: t }) {
  const rewrite = (node, key) => {
    const next = rebrandText(node[key]);
    if (next !== node[key]) node[key] = next;
  };
  return {
    name: "arca-brand",
    visitor: {
      StringLiteral(p, state) {
        if (!isOwnSource(state.filename)) return;
        // Object keys and import sources are identifiers in disguise.
        if (p.parentPath.isImportDeclaration() || p.parentPath.isExportDeclaration()) return;
        if (p.parentPath.isObjectProperty() && p.parentKey === "key") return;
        const next = rebrandText(p.node.value);
        if (next !== p.node.value) p.replaceWith(t.stringLiteral(next));
      },
      TemplateElement(p, state) {
        if (!isOwnSource(state.filename)) return;
        const raw = rebrandText(p.node.value.raw);
        if (raw !== p.node.value.raw) {
          p.node.value = { raw, cooked: rebrandText(p.node.value.cooked ?? raw) };
        }
      },
      JSXText(p, state) {
        if (!isOwnSource(state.filename)) return;
        rewrite(p.node, "value");
        if (p.node.extra) delete p.node.extra;
      },
      RegExpLiteral(p, state) {
        if (!isOwnSource(state.filename)) return;
        const rule = REGEX_RULES.find((r) => r.from === p.node.pattern);
        if (rule) p.node.pattern = rule.to;
      },
      CallExpression(p, state) {
        // I18nProvider requires committed catalogs; point it at the re-keyed copies.
        if (!isOwnSource(state.filename)) return;
        const [arg] = p.node.arguments;
        if (!t.isIdentifier(p.node.callee, { name: "require" }) || !t.isStringLiteral(arg)) return;
        const match = /^\.\/translations\/([^/]+\.json)$/.exec(arg.value);
        if (!match || !state.filename.endsWith(path.join("src", "i18n", "I18nProvider.tsx"))) return;
        arg.value = path.join(GENERATED_CATALOGS, match[1]);
      },
    },
  };
}

const CATALOGS = path.join(__dirname, "src", "i18n", "translations");
const GENERATED_CATALOGS = path.join(__dirname, ".generated", "arca-translations");

/**
 * GT catalogs are keyed by a hash of the English source. Rewriting the English in the bundle
 * changes that hash, so re-key every affected entry and rebrand every translation.
 */
function generateCatalogs() {
  const fromGt = createRequire(require.resolve("gt-react-native", { paths: [__dirname] }));
  const { hashSource } = fromGt("generaltranslation/id");
  const english = JSON.parse(fs.readFileSync(path.join(CATALOGS, "en.json"), "utf8"));
  const renamed = new Map();
  for (const [key, source] of Object.entries(english)) {
    if (!needsRebrand(JSON.stringify(source))) continue;
    const dataFormat = ["ICU", "JSX"].find((f) => hashSource({ source, dataFormat: f }) === key);
    if (dataFormat) renamed.set(key, hashSource({ source: rebrandDeep(source), dataFormat }));
  }
  fs.mkdirSync(GENERATED_CATALOGS, { recursive: true });
  for (const file of fs.readdirSync(CATALOGS).filter((f) => f.endsWith(".json"))) {
    const catalog = JSON.parse(fs.readFileSync(path.join(CATALOGS, file), "utf8"));
    const next = Object.fromEntries(
      Object.entries(catalog).map(([key, value]) => [renamed.get(key) ?? key, rebrandDeep(value)]),
    );
    const out = path.join(GENERATED_CATALOGS, file);
    const text = `${JSON.stringify(next)}\n`;
    if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== text) fs.writeFileSync(out, text);
  }
  return renamed.size;
}

module.exports = { babelPlugin, generateCatalogs, rebrandText };

if (require.main === module) {
  // Self-check: node arca-brand.cjs
  const assert = require("node:assert");
  assert.equal(rebrandText("Sent by T3 Code"), "Sent by Arca");
  assert.equal(rebrandText("Sign in to T3 Connect"), "Sign in to Relay");
  assert.equal(rebrandText("Your T3 account"), "Your Arca account");
  assert.equal(rebrandText("T3 Chat theme"), "T3 Chat theme");
  assert.equal(rebrandText("T3 Tools, Inc."), "T3 Tools, Inc.");
  assert.equal(rebrandText("T3WebSocket"), "T3WebSocket");
  assert.equal(rebrandText("t3code://threads/a"), "arcat://threads/a");
  assert.equal(rebrandText("t3code-dev://"), "arcat-dev://");
  assert.equal(rebrandText("t3code:"), "arca-desktop:");
  assert.equal(rebrandText("t3code"), "t3code");
  assert.equal(rebrandText(`${FORK_NOTICE} x`), `${FORK_NOTICE} x`);
  console.log(`ok, ${generateCatalogs()} catalog keys re-keyed`);
}
