// Arca fork: the user-visible rebrand and the T3-isolation constants, applied to build output.
// Upstream sources and tests stay untouched, so upstream merges stay clean. See ARCA-FORK.md.
// @effect-diagnostics nodeBuiltinImport:off - Build config runs before any Effect runtime.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

/**
 * The ONE place the product identity lives. Flip `productName`/`displayName` (and the ids if wanted) to rename the app;
 * the bundle rewrite, the packager and the web UI (via upstream's APP_BASE_NAME) all read it.
 */
export const ARCA_PRODUCT = {
  /** File and system name: the .app bundle, DMG, dock, userData. Must not be "Arca": /Applications/Arca.app is the Swift app. */
  productName: "Arca AGI",
  /** Name shown inside the UI: wordmark, window title, About heading. */
  displayName: "Arca",
  appId: "com.thezone.arca.t.desktop", // kept from the Arca T build
  /** Electron userData folder under ~/Library/Application Support. */
  userDataDir: "Arca AGI",
  /** App URL scheme; dev builds use `${scheme}-dev`. `arca://` belongs to the native Arca app. */
  scheme: "arcat",
  /** Server data home, instead of T3 Code's ~/.t3. */
  homeDir: ".arca-t",
  /** First port the bundled backend tries, instead of T3 Code's 3773. */
  firstPort: 3873,
  repoUrl: "https://github.com/minsungp/t3code",
} as const;

const P = ARCA_PRODUCT;
/** Split so the "T3 Code" rule below never rewrites the attribution itself. */
const ATTRIBUTION = `An unofficial fork based on the ${["T", "3 Code"].join("")} source code. Not affiliated with, endorsed by, or maintained by T3 Tools, Inc.`;
export const ARCA_LEGAL_NOTICE = `${ATTRIBUTION} Source code licensed under the MIT License. Copyright (c) 2026 T3 Tools Inc.`;

interface Rule {
  readonly from: string | RegExp;
  readonly to: string;
  /** Builds that must contain this text. A missing match fails the build after an upstream sync. */
  readonly required?: ReadonlyArray<"desktop" | "server">;
}

/** Applied in order: exact code first, then specific phrases, then general ones. */
export const ARCA_BRAND_RULES: ReadonlyArray<Rule> = [
  // Isolation from an installed T3 Code: data, profile, deep links, port, app id, analytics.
  {
    from: 'input.joinPath(input.homeDirectory, ".t3")',
    to: `input.joinPath(input.homeDirectory, ${JSON.stringify(P.homeDir)})`,
    required: ["desktop"],
  },
  {
    from: '{ current: "t3code-v2", legacy: "T3 Code (Alpha)" }',
    to: `{ current: ${JSON.stringify(P.userDataDir)}, legacy: ${JSON.stringify(P.userDataDir)} }`,
    required: ["desktop"],
  },
  {
    from: 'const V1_PROFILE_NAMES = ["T3 Code (Alpha)", "t3code"];',
    to: "const V1_PROFILE_NAMES: string[] = [];",
    required: ["desktop"],
  },
  {
    from: 'const DESKTOP_PRODUCTION_SCHEME = "t3code";',
    to: `const DESKTOP_PRODUCTION_SCHEME = ${JSON.stringify(P.scheme)};`,
    required: ["desktop"],
  },
  {
    from: 'development ? "t3code-dev" : "t3code"',
    to: `development ? "${P.scheme}-dev" : "${P.scheme}"`,
  },
  { from: 'scheme = "t3code"', to: `scheme = "${P.scheme}"` },
  { from: "/^t3code(?:-[a-z]+)?:$/", to: `/^${P.scheme}(?:-[a-z]+)?:$/` },
  { from: '"t3code:"', to: `"${P.scheme}:"` },
  { from: "t3code-dev", to: `${P.scheme}-dev` },
  { from: "t3code://", to: `${P.scheme}://` },
  { from: "com.t3tools.t3code", to: P.appId, required: ["desktop"] },
  {
    from: "const DEFAULT_DESKTOP_BACKEND_PORT = 3773;",
    to: `const DEFAULT_DESKTOP_BACKEND_PORT = ${P.firstPort};`,
    required: ["desktop"],
  },
  // Window title, menus ("About Arca T") and the keychain Safe Storage name use the plain name.
  {
    from: "displayName: `${APP_BASE_NAME} (${stageLabel})`,",
    to: 'displayName: stageLabel === "Beta" ? APP_BASE_NAME : `${APP_BASE_NAME} (${stageLabel})`,',
    required: ["desktop"],
  },
  {
    from: "`${environment.branding.baseName} ${environment.branding.stageLabel}`,",
    to: 'environment.branding.stageLabel === "Beta" ? environment.branding.baseName : `${environment.branding.baseName} ${environment.branding.stageLabel}`,',
    required: ["desktop"],
  },
  // The macOS About panel carries the unofficial-fork statement and the MIT notice.
  // "T" is written as \u0054 so the later name rules can't rewrite the attribution itself.
  // `copyright` is the line AppKit sets small, centered and grey under the version; `credits`
  // would be a large left-aligned text block.
  {
    from: "applicationName: environment.displayName,",
    to: `applicationName: environment.displayName,\n      copyright: ${JSON.stringify(ARCA_LEGAL_NOTICE).replaceAll("T3", "\\u00543")},`,
    required: ["desktop"],
  },
  // Analytics are off (rule below), so drop upstream's "collects usage data" notices.
  {
    from: "function TelemetryNotice({ environmentId }: { readonly environmentId: EnvironmentId }) {",
    to: "function TelemetryNotice({ environmentId }: { readonly environmentId: EnvironmentId }) {\n  if (environmentId) return null;",
  },
  {
    from: '"How we handle your data, including the pseudonymous product usage data T3 Code collects."',
    to: '"How we handle your data. This build sends no product usage data."',
  },
  // Never install a `t3` command on first launch: it would shadow an installed T3 Code's CLI.
  {
    from: "if (!environment.isPackaged || (yield* exists(firstLaunchMarker))) return;",
    to: "return;",
    required: ["desktop"],
  },
  // Upstream analytics report to T3 Tools. Off unless T3CODE_TELEMETRY_ENABLED=1.
  {
    from: "const enabledByDefault = !isCiEnvironment(hostEnvironment);",
    to: "const enabledByDefault = false;",
    required: ["server"],
  },
  // Links that would send users to T3's site.
  { from: "[T3 Code](https://t3.codes)", to: P.displayName },
  { from: "https://t3.codes/download", to: P.repoUrl },
  { from: "https://t3.codes/privacy-policy", to: `${P.repoUrl}/blob/arca/main/ARCA-FORK.md` },
  // Names. "T3 Tools" and "T3 Chat" stay: factual references to the company and its product.
  { from: "T3 Code", to: P.displayName },
  { from: "T3-Code", to: P.displayName },
  { from: "T3 Connect", to: "Relay" },
  { from: "T3-Connect", to: "Relay" },
  // Bare "T3" in prose only: not identifiers (`T3:`, `T3.workflow`, `[T3.Env]`) or T3's company/product.
  { from: /(?<=^|\\n|[^\w.$[])T3(?![\w.$:\]]|[ -]?(?:Chat|Tools)\b)/g, to: P.displayName },
];

/** The DMG background: T3's mark becomes the product name in the system font. */
export function rebrandDmgBackground(svg: string): string {
  const mark = /  <!-- Official mark[\s\S]*?<\/svg>\n/;
  if (!mark.test(svg))
    throw new Error(
      "Arca brand: the T3 mark in the DMG background moved upstream; update rebrandDmgBackground.",
    );
  return rebrandText(
    svg
      .replace("Drag T3 Code into Applications.", `Drag ${P.productName} into Applications.`)
      .replace(
        mark,
        `  <text x="32" y="40" font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" font-size="18" font-weight="500" fill="#303034">${P.displayName}</text>\n`,
      ),
  );
}

const replaceAll = (text: string, from: string | RegExp, to: string) =>
  typeof from === "string" ? text.split(from).join(to) : text.replace(from, to);

const matches = (text: string, from: string | RegExp) =>
  typeof from === "string" ? text.includes(from) : new RegExp(from.source).test(text);

export function rebrandText(text: string, seen?: Set<Rule>): string {
  let out = text;
  for (const rule of ARCA_BRAND_RULES) {
    if (!matches(out, rule.from)) continue;
    seen?.add(rule);
    out = replaceAll(out, rule.from, rule.to);
  }
  return out;
}

const needsRebrand = (text: string) => ARCA_BRAND_RULES.some((rule) => matches(text, rule.from));

const rebrandDeep = (value: unknown): unknown =>
  typeof value === "string"
    ? rebrandText(value)
    : Array.isArray(value)
      ? value.map(rebrandDeep)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rebrandDeep(v)]))
        : value;

const REPO_ROOT = NodePath.resolve(NodeURL.fileURLToPath(import.meta.url), "../../..");

type HashSource = (input: { source: unknown; dataFormat: "ICU" | "JSX" }) => string;
let hashSource: HashSource | undefined;
function loadHashSource(): HashSource {
  if (hashSource) return hashSource;
  const fromDesktop = NodeModule.createRequire(
    NodePath.join(REPO_ROOT, "apps/desktop/package.json"),
  );
  const fromGt = NodeModule.createRequire(fromDesktop.resolve("gt-i18n"));
  hashSource = (fromGt("generaltranslation/id") as { hashSource: HashSource }).hashSource;
  return hashSource;
}

/**
 * GT catalogs are keyed by a hash of the English source. Rewriting the English in the bundle
 * changes that hash, so re-key every affected entry and rebrand every translation.
 */
export function rekeyCatalog(
  catalog: Record<string, unknown>,
  english: Record<string, unknown>,
): Record<string, unknown> {
  const hash = loadHashSource();
  const renamed = new Map<string, string>();
  for (const [key, source] of Object.entries(english)) {
    if (!needsRebrand(JSON.stringify(source))) continue;
    const dataFormat = (["ICU", "JSX"] as const).find(
      (f) => hash({ source, dataFormat: f }) === key,
    );
    if (dataFormat) renamed.set(key, hash({ source: rebrandDeep(source), dataFormat }));
  }
  return Object.fromEntries(
    Object.entries(catalog).map(([key, value]) => [renamed.get(key) ?? key, rebrandDeep(value)]),
  );
}

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const CATALOG_FILE = /[\\/]i18n[\\/]translations[\\/][^\\/]+\.json$/;

/** Vite / Rolldown plugin. Runs before JSON and TS handling so it sees raw source. */
const ENTRY_FOR_BUILD = { desktop: "apps/desktop/src/main.ts", server: "apps/server/src/bin.ts" };

export function arcaBrandPlugin(build?: "desktop" | "server") {
  const seen = new Set<Rule>();
  let sawEntry = false;
  return {
    name: "arca:brand",
    enforce: "pre" as const,
    // Vite: build output only, so dev and upstream tests see upstream text.
    apply: "build" as const,
    transform(code: string, id: string) {
      const file = id.split("?")[0]!;
      if (file.includes("node_modules")) return null;
      if (build && file.replaceAll("\\", "/").endsWith(ENTRY_FOR_BUILD[build])) sawEntry = true;
      if (CATALOG_FILE.test(file)) {
        const english = JSON.parse(
          NodeFS.readFileSync(NodePath.join(NodePath.dirname(file), "en.json"), "utf8"),
        ) as Record<string, unknown>;
        const catalog = rekeyCatalog(JSON.parse(code) as Record<string, unknown>, english);
        return { code: JSON.stringify(catalog), map: null };
      }
      if (!SOURCE_FILE.test(file) || !needsRebrand(code)) return null;
      return { code: rebrandText(code, seen), map: null };
    },
    buildEnd(error?: unknown) {
      // Partial bundles (tests that pack one entry) skip the check.
      if (error || !build || !sawEntry) return;
      const missing = ARCA_BRAND_RULES.filter((r) => r.required?.includes(build) && !seen.has(r));
      if (missing.length > 0) {
        throw new Error(
          `Arca brand rules no longer match upstream source (update scripts/lib/arca-brand.ts):\n${missing.map((r) => `  ${String(r.from)}`).join("\n")}`,
        );
      }
    },
    transformIndexHtml: {
      order: "post" as const,
      handler: (html: string) => rebrandText(html),
    },
    // Files under public/ skip the module graph.
    writeBundle(options: { dir?: string }) {
      if (!options.dir) return;
      const manifest = NodePath.join(options.dir, "manifest.webmanifest");
      if (NodeFS.existsSync(manifest)) {
        NodeFS.writeFileSync(manifest, rebrandText(NodeFS.readFileSync(manifest, "utf8")));
      }
    },
  };
}

/** Adds the plugin to every `vp pack` entry; the first entry (main) enforces the required rules. */
export function withArcaBrand<T extends { plugins?: unknown }>(entries: T[]): T[] {
  return entries.map((entry, index) => ({
    ...entry,
    plugins: [
      arcaBrandPlugin(index === 0 ? "desktop" : undefined),
      ...((entry.plugins as unknown[] | undefined) ?? []),
    ],
  }));
}
