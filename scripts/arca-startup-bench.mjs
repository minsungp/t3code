// Arca fork: times a packaged app from spawn to first paint, first on-top text input, and the
// desktop's "backend ready". Cold runs drop the file cache (`sudo -n purge`) and compile cache.
// node scripts/arca-startup-bench.mjs --app X.app --runs 7 --mode cold|warm [--home dir] [--fixture db]
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

const { values } = NodeUtil.parseArgs({
  options: {
    app: { type: "string" },
    runs: { type: "string", default: "5" },
    mode: { type: "string", default: "warm" },
    out: { type: "string" },
    home: { type: "string" },
    fixture: { type: "string" },
  },
});
const appPath = values.app;
if (!appPath) throw new Error("--app is required");
const macOS = NodePath.join(appPath, "Contents/MacOS");
const executable = NodePath.join(macOS, NodeFS.readdirSync(macOS)[0]);
const home =
  values.home ?? NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), `bench-${NodePath.basename(appPath, ".app").replace(/\W+/g, "-")}-`));
const t3Home = NodePath.join(home, "t3");
if (!NodeFS.existsSync(NodePath.join(t3Home, "userdata"))) {
  NodeFS.mkdirSync(NodePath.join(t3Home, "userdata"), { recursive: true });
  if (values.fixture) NodeFS.copyFileSync(values.fixture, NodePath.join(t3Home, "userdata/statev2.sqlite"));
}
const TIMEOUT = 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  return {
    send: (method, params = {}) =>
      new Promise((res) => {
        const msgId = ++id;
        pending.set(msgId, res);
        // A page that reloads or closes never answers; report it as no result.
        setTimeout(() => pending.delete(msgId) && res({}), 1000);
        try {
          ws.send(JSON.stringify({ id: msgId, method, params }));
        } catch {
          res({});
        }
      }),
    close: () => ws.close(),
  };
}

// Runs in the page. Returns epoch ms for paint and for the first enabled text input, or null.
const PROBE = `(() => {
  const fcp = performance.getEntriesByName("first-contentful-paint")[0];
  const w = window.__arcaBench ??= {};
  if (w.interactive == null) {
    // The first enabled text input that is on top (not covered by another page or overlay).
    const el = [...document.querySelectorAll('textarea, [contenteditable="true"]')].find((e) => {
      if (e.disabled) return false;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && (hit === e || e.contains(hit));
    });
    if (el) {
      w.interactive = performance.timeOrigin + performance.now();
      const scripts = performance.getEntriesByType("resource").filter((e) => /[.]m?js([?]|$)/.test(e.name));
      w.js = { files: scripts.length, kb: Math.round(scripts.reduce((n, e) => n + (e.decodedBodySize || 0), 0) / 1024) };
      w.input = el.closest("[data-arca-instant-home]") ? "instant-home" : el.dataset.arcaComposer !== undefined ? "home" : el.tagName.toLowerCase();
    }
  }
  return JSON.stringify({
    url: location.href,
    input: w.input ?? null,
    js: w.js ?? null,
    paint: fcp ? performance.timeOrigin + fcp.startTime : null,
    interactive: w.interactive ?? null,
  });
})()`;

function backendReadyAt(sinceMs) {
  const logDir = NodePath.join(t3Home, "userdata/logs");
  const trace = NodePath.join(logDir, "desktop.trace.ndjson");
  let best = null;
  for (const file of [trace]) {
    if (!NodeFS.existsSync(file)) continue;
    for (const line of NodeFS.readFileSync(file, "utf8").split("\n")) {
      if (!line.includes("backend ready")) continue;
      // Trace lines carry span events with epoch nanosecond timestamps.
      const m = /"timeUnixNano":"?(\d{13,})/.exec(line) ?? /"timestamp":"([^"]+)"/.exec(line);
      if (!m) continue;
      const t = m[1].length > 13 && /^\d+$/.test(m[1]) ? Number(m[1].slice(0, 13)) : Date.parse(m[1]);
      if (t >= sinceMs && (best === null || t < best)) best = t;
    }
  }
  return best;
}

async function runOnce(index, mode) {
  if (mode === "cold") {
    NodeFS.rmSync(NodePath.join(NodeOS.tmpdir(), "t3code", "compile-cache"), { recursive: true, force: true });
    NodeChildProcess.execFileSync("sudo", ["-n", "purge"]);
    await sleep(1500);
  }
  const start = Date.now();
  const child = NodeChildProcess.spawn(executable, ["--remote-debugging-port=0"], {
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      T3CODE_HOME: t3Home,
      T3CODE_TELEMETRY_ENABLED: "false",
      T3CODE_DISABLE_AUTO_UPDATE: "true",
    },
  });
  let stderr = "";
  const wsUrl = await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error("no DevTools")), TIMEOUT);
    child.stderr.on("data", (c) => {
      stderr += c;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(stderr);
      if (m) {
        clearTimeout(timer);
        res(m[1]);
      }
    });
  });
  const port = new URL(wsUrl).port;
  let result = null;
  let page = null;
  let pageUrl = null;
  while (Date.now() - start < TIMEOUT) {
    if (!page) {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
      const t = targets.find((x) => x.type === "page" && !x.url.startsWith("devtools") && x.webSocketDebuggerUrl && !/capture/.test(x.url));
      if (t) {
        page = await cdp(t.webSocketDebuggerUrl).catch(() => null);
        pageUrl = t.url;
      }
    }
    if (page) {
      const r = await page.send("Runtime.evaluate", { expression: PROBE, returnByValue: true });
      if (!r.result) {
        page.close();
        page = null;
      }
      const v = r.result?.result?.value ? JSON.parse(r.result.result.value) : null;
      if (v?.interactive) {
        result = v;
        break;
      }
    }
    await sleep(10);
  }
  // Give the log a moment to flush the backend-ready span.
  let server = null;
  for (let i = 0; i < 100 && server === null; i++) {
    server = backendReadyAt(start);
    if (server === null) await sleep(100);
  }
  page?.close();
  child.kill("SIGTERM");
  await new Promise((r) => {
    const t = setTimeout(() => {
      child.kill("SIGKILL");
      r();
    }, 10_000);
    child.once("exit", () => {
      clearTimeout(t);
      r();
    });
  });
  await sleep(1000);
  const row = {
    run: index,
    mode,
    paint: result?.paint ? Math.round(result.paint - start) : null,
    interactive: result?.interactive ? Math.round(result.interactive - start) : null,
    server: server ? server - start : null,
    url: result?.url ?? pageUrl,
    input: result?.input ?? null,
    js: result?.js ?? null,
  };
  console.log(JSON.stringify(row));
  return row;
}

const median = (xs) => {
  const s = xs.filter((x) => x !== null).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};
const runs = Number(values.runs);
// One unmeasured launch seeds the home (migrations, first-run setup).
await runOnce(-1, "warm");
const rows = [];
for (let i = 0; i < runs; i++) rows.push(await runOnce(i, values.mode));
const summary = {};
for (const key of ["paint", "interactive", "server"]) {
  const xs = rows.map((r) => r[key]).filter((x) => x !== null);
  summary[key] = { p50: median(xs), min: Math.min(...xs), max: Math.max(...xs), raw: rows.map((r) => r[key]) };
}
const report = { app: appPath, mode: values.mode, runs, home, summary };
console.log(JSON.stringify(report, null, 2));
if (values.out) NodeFS.writeFileSync(values.out, JSON.stringify(report, null, 2));
