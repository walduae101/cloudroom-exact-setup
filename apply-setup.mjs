#!/usr/bin/env node
/**
 * Cross-platform Cloudroom Exact Setup Applier, Non-Destructive Sync Updater,
 * and 16-Point Parity Verifier. Zero external dependencies (Node.js built-ins only).
 *
 * Flags:
 *   --dry-run                    Preview every change without touching Cloudroom.
 *   --verify-only                Compare live Cloudroom against setup-manifest.json (16 checks).
 *   --sync-update                Non-destructive update: update plugins in-place & sync deltas
 *                                without removing user plugins or resetting data.
 *   --strict-github-sources      Fail check #16 if custom plugins use local path: instead of GitHub.
 *   --skip-arabic-instructions   Default Command Center locale to 'en' & skip Arabic AGENTS.md rule.
 *   --skip-remove-plugins        Keep pre-existing non-builtin plugins during initial install.
 *   --no-setup-apply             Skip 'room-cli setup apply' and install catalog plugins individually.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const PACK_DIR = path.dirname(__filename);
const MANIFEST_PATH = path.join(PACK_DIR, "setup-manifest.json");
const EXPORT_PATH = path.join(PACK_DIR, "cloudroom-setup-export.json");

const argv = process.argv.slice(2);
const FLAGS = {
  dryRun: argv.includes("--dry-run"),
  verifyOnly: argv.includes("--verify-only"),
  syncUpdate: argv.includes("--sync-update"),
  strictGithubSources: argv.includes("--strict-github-sources"),
  skipArabic: argv.includes("--skip-arabic-instructions"),
  skipRemovePlugins: argv.includes("--skip-remove-plugins"),
  noSetupApply: argv.includes("--no-setup-apply"),
  help: argv.includes("--help") || argv.includes("-h"),
};

if (FLAGS.help) {
  console.log(`Usage: node apply-setup.mjs [options]

Options:
  --dry-run                    Preview all actions without modifying Cloudroom
  --verify-only                Check live Cloudroom against setup-manifest.json (16 checks)
  --sync-update                Non-destructive update in-place (never removes plugins/data)
  --strict-github-sources      Require custom plugins to track GitHub semver sources
  --skip-arabic-instructions   Use English Command Center default & skip Arabic rule
  --skip-remove-plugins        Keep pre-existing non-builtin plugins
  --no-setup-apply             Skip 'room-cli setup apply'
  -h, --help                   Show this help
`);
  process.exit(0);
}

const isWin = process.platform === "win32";

function resolveWhich(binNames) {
  const pathEnv = process.env.PATH || "";
  for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
    for (const name of binNames) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }
  return null;
}

function unwrapWindowsRoomCliScript(cmdPath, depth) {
  if (depth > 4) return null;
  try {
    const dir = path.dirname(cmdPath);
    const text = fs.readFileSync(cmdPath, "utf8");
    if (text.includes('"%~dp0room-cli"')) {
      const jsPath = path.join(dir, "room-cli");
      if (fs.existsSync(jsPath)) return jsPath;
    }
    const match = text.match(/"%~dp0([^"]+room-cli\.cmd)"/i);
    if (match) {
      const next = path.resolve(dir, match[1]);
      if (fs.existsSync(next)) return unwrapWindowsRoomCliScript(next, depth + 1);
    }
  } catch {
    // Fallback to wrapper directly.
  }
  return null;
}

function locateRoomCli() {
  const candidates = [];
  const found = resolveWhich(
    isWin ? ["room-cli.cmd", "room-cli.exe", "room-cli.CMD", "room-cli"] : ["room-cli"],
  );
  if (found) candidates.push(found);

  if (isWin) {
    const home = os.homedir();
    const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    candidates.push(
      path.join(home, ".local", "bin", "room-cli.CMD"),
      path.join(localAppData, "Programs", "Cloudroom", "resources", "app.asar.unpacked", "node_modules", "room-runtime", "host-daemon", "dist", "room-cli"),
      path.join(localAppData, "Programs", "Cloudroom", "resources", "app.asar.unpacked", "node_modules", "room-runtime", "host-daemon", "dist", "room-cli.cmd"),
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Cloudroom.app/Contents/Resources/app.asar.unpacked/node_modules/room-runtime/host-daemon/dist/room-cli",
      path.join(os.homedir(), ".local", "bin", "room-cli"),
      "/usr/local/bin/room-cli",
    );
  } else {
    candidates.push(path.join(os.homedir(), ".local", "bin", "room-cli"), "/usr/local/bin/room-cli");
  }

  for (const cand of candidates) {
    if (!fs.existsSync(cand)) continue;
    if (isWin && /\.cmd$/i.test(cand)) {
      const unwrapped = unwrapWindowsRoomCliScript(cand, 0);
      if (unwrapped) return { mode: "node", target: unwrapped, display: unwrapped };
      return { mode: "cmd", target: cand, display: cand };
    }
    if (path.basename(cand) === "room-cli" && isWin) {
      return { mode: "node", target: cand, display: cand };
    }
    return { mode: "bin", target: cand, display: cand };
  }
  return null;
}

function makeRoomRunner(cli) {
  return function runRoom(args, opts = {}) {
    const timeout = opts.timeout ?? 240_000;
    const spawnOpts = {
      encoding: "utf8",
      cwd: opts.cwd || PACK_DIR,
      timeout,
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
    };
    let res;
    if (cli.mode === "node") {
      res = spawnSync(process.execPath, [cli.target, ...args], { ...spawnOpts, shell: false });
    } else if (cli.mode === "cmd") {
      res = spawnSync(cli.target, args, { ...spawnOpts, shell: true });
    } else {
      res = spawnSync(cli.target, args, { ...spawnOpts, shell: false });
    }
    return {
      rc: res.status ?? (res.error ? 1 : 0),
      out: (res.stdout || "").trim(),
      err: (res.stderr || "").trim(),
      error: res.error || null,
    };
  };
}

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    const o = raw.indexOf("{");
    const a = raw.indexOf("[");
    const start = o >= 0 && a >= 0 ? Math.min(o, a) : Math.max(o, a);
    if (start >= 0) {
      try {
        return JSON.parse(raw.slice(start));
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function normalizePlugins(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.plugins)) return raw.plugins;
  return [];
}

function normalizeUiPrefs(raw) {
  const out = {};
  if (!raw) return out;
  const source = raw.preferences && typeof raw.preferences === "object" ? raw.preferences : raw;
  if (Array.isArray(source)) {
    for (const item of source) {
      if (item && typeof item === "object" && "key" in item) out[item.key] = item.value;
    }
    return out;
  }
  for (const [k, v] of Object.entries(source)) {
    out[k] = v && typeof v === "object" && "value" in v && "revision" in v ? v.value : v;
  }
  return out;
}

function normalizePluginConfig(raw) {
  if (!raw || typeof raw !== "object") return {};
  if (raw.values && typeof raw.values === "object") return raw.values;
  if (raw.settings && typeof raw.settings === "object") return raw.settings;
  return raw;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  if (typeof a === "object") {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (!deepEqual(ka, kb)) return false;
    return ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

function formatCliValue(val) {
  if (val === null) return "null";
  if (typeof val === "boolean") return val ? "true" : "false";
  if (typeof val === "number") return String(val);
  if (Array.isArray(val) || typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function getPonytailConfigPath() {
  if (isWin) {
    const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "ponytail", "config.json");
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(xdg, "ponytail", "config.json");
}

function isArabicOptional(manifest, pluginId, key) {
  return (manifest.arabicOptionalPluginKeys || []).some(
    (entry) => entry.pluginId === pluginId && entry.key === key,
  );
}

function getCustomPlugins(manifest) {
  return manifest.plugins.githubCustom || manifest.plugins.localBundled || [];
}

function ensureOk(res, label) {
  if (res.rc !== 0) {
    console.error(`  [ERROR] ${label}: ${res.err || res.out || res.error?.message || `exit ${res.rc}`}`);
    return false;
  }
  return true;
}

function collectLiveState(runRoom, dataDir) {
  const settingsShow = parseJsonSafe(runRoom(["settings", "show", "--json"]).out, {});
  const uiPrefs = normalizeUiPrefs(parseJsonSafe(runRoom(["settings", "ui", "list", "--json"]).out, {}));
  const plugins = normalizePlugins(parseJsonSafe(runRoom(["plugin", "list", "--json"]).out, []));
  const keepAwake = parseJsonSafe(runRoom(["keep-awake", "status", "--json"]).out, null);
  const director = parseJsonSafe(runRoom(["director", "status", "--json"]).out, null);
  const snippetsRaw = parseJsonSafe(runRoom(["snippets", "list", "--json"]).out, []);
  const skillsRaw = parseJsonSafe(runRoom(["skill", "list", "--json"]).out, {});
  const ponytailPath = getPonytailConfigPath();
  let ponytail = null;
  if (fs.existsSync(ponytailPath)) {
    try {
      ponytail = JSON.parse(fs.readFileSync(ponytailPath, "utf8"));
    } catch {
      ponytail = { __parseError: true };
    }
  }
  const ccDefaultsRes = runRoom(["command-center", "defaults"]);
  const commandCenterDefaults = parseJsonSafe(ccDefaultsRes.out, null);
  const agentsPath = path.join(dataDir, "AGENTS.md");
  const agentsMd = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath, "utf8").trim() : null;

  return {
    settingsShow,
    uiPrefs,
    plugins,
    keepAwake,
    director,
    snippets: Array.isArray(snippetsRaw) ? snippetsRaw : [],
    skills: Array.isArray(skillsRaw?.skills) ? skillsRaw.skills : [],
    ponytail,
    ponytailPath,
    commandCenterDefaults,
    agentsMd,
    agentsPath,
  };
}

function verifyAgainstManifest(runRoom, manifest, dataDir) {
  const live = collectLiveState(runRoom, dataDir);
  const results = [];
  const add = (category, ok, detail) => results.push({ category, ok, detail });
  const customPlugins = getCustomPlugins(manifest);

  // 1. Non-builtin plugin set
  const nonBuiltinLive = live.plugins.filter((p) => p.provenance !== "builtin");
  const expectedIds = new Set([
    ...manifest.plugins.catalog.map((p) => p.id),
    ...customPlugins.map((p) => p.id),
  ]);
  const liveIds = new Set(nonBuiltinLive.map((p) => p.id));
  const missing = [...expectedIds].filter((id) => !liveIds.has(id));
  const extra = [...liveIds].filter((id) => !expectedIds.has(id));
  const disabled = nonBuiltinLive.filter((p) => !p.enabled).map((p) => p.id);
  add(
    "non-builtin-plugins",
    missing.length === 0 && extra.length === 0 && disabled.length === 0,
    missing.length || extra.length || disabled.length
      ? `missing=[${missing.join(",")}] extra=[${extra.join(",")}] disabled=[${disabled.join(",")}]`
      : `${nonBuiltinLive.length}/${expectedIds.size} exact & enabled`,
  );

  // 2. Custom plugins health
  const healthIssues = [];
  for (const cp of customPlugins) {
    const found = live.plugins.find((p) => p.id === cp.id);
    const errCount = found?.handlerStats?.errorCount ?? found?.errorCount ?? 0;
    if (!found) healthIssues.push(`${cp.id}: missing`);
    else if (found.status !== "running" || errCount > 0) {
      healthIssues.push(`${cp.id}: status=${found.status}, errors=${errCount}`);
    }
  }
  add(
    "custom-plugins-health",
    healthIssues.length === 0,
    healthIssues.length ? healthIssues.join("; ") : customPlugins.map((p) => p.id).join(" & ") + " running (0 errors)",
  );

  // 3. Builtin plugins
  const builtinLive = live.plugins.filter((p) => p.provenance === "builtin");
  const expEn = new Set(manifest.plugins.builtinEnabled);
  const expDis = new Set(manifest.plugins.builtinDisabled);
  const bIssues = [];
  for (const bp of builtinLive) {
    if (expEn.has(bp.id) && !bp.enabled) bIssues.push(`${bp.id}: expected enabled`);
    if (expDis.has(bp.id) && bp.enabled) bIssues.push(`${bp.id}: expected disabled`);
    if (!expEn.has(bp.id) && !expDis.has(bp.id) && bp.enabled) bIssues.push(`${bp.id}: unexpected enabled`);
  }
  for (const id of expEn) {
    if (!builtinLive.some((b) => b.id === id)) bIssues.push(`${id}: builtin missing`);
  }
  add(
    "builtin-plugins",
    bIssues.length === 0,
    bIssues.length ? bIssues.join("; ") : `${expEn.size} enabled, ${expDis.size} disabled`,
  );

  // 4. General settings
  const liveGen = live.settingsShow.generalSettings || {};
  const genBad = [];
  for (const [k, v] of Object.entries(manifest.generalSettings)) {
    if (!deepEqual(liveGen[k], v)) genBad.push(`${k}: got=${JSON.stringify(liveGen[k])} expected=${JSON.stringify(v)}`);
  }
  add("general-settings", genBad.length === 0, genBad.length ? genBad.join("; ") : `${Object.keys(manifest.generalSettings).length} keys matched`);

  // 5. Experiments
  const liveExp = live.settingsShow.experiments || {};
  const expBad = [];
  for (const [k, v] of Object.entries(manifest.experiments)) {
    if (!deepEqual(liveExp[k], v)) expBad.push(`${k}: got=${JSON.stringify(liveExp[k])} expected=${JSON.stringify(v)}`);
  }
  add("experiments", expBad.length === 0, expBad.length ? expBad.join("; ") : `${Object.keys(manifest.experiments).length} keys matched`);

  // 6. Theme
  const liveApp = live.settingsShow.appearance || {};
  const themeOk = liveApp.themeId === manifest.theme.themeId && liveApp.faviconColor === manifest.theme.faviconColor;
  add("theme", themeOk, `themeId=${liveApp.themeId}, faviconColor=${liveApp.faviconColor}`);

  // 7. UI preferences
  const uiBad = [];
  for (const [k, v] of Object.entries(manifest.uiPreferences)) {
    if (!deepEqual(live.uiPrefs[k], v)) uiBad.push(`${k}: got=${JSON.stringify(live.uiPrefs[k])} expected=${JSON.stringify(v)}`);
  }
  add("ui-preferences", uiBad.length === 0, uiBad.length ? uiBad.join("; ") : `${Object.keys(manifest.uiPreferences).length} keys matched`);

  // 8. Plugin configs
  const pcBad = [];
  let pcCount = 0;
  for (const [pid, expCfg] of Object.entries(manifest.pluginConfigs)) {
    const cfgRes = runRoom(["plugin", "config", pid, "--json"]);
    if (cfgRes.rc !== 0) {
      pcBad.push(`${pid}: unreadable`);
      continue;
    }
    const liveCfg = normalizePluginConfig(parseJsonSafe(cfgRes.out, {}));
    for (const [k, v] of Object.entries(expCfg)) {
      if (FLAGS.skipArabic && isArabicOptional(manifest, pid, k)) continue;
      pcCount += 1;
      if (!deepEqual(liveCfg[k], v)) pcBad.push(`${pid}.${k}: got=${JSON.stringify(liveCfg[k])} expected=${JSON.stringify(v)}`);
    }
  }
  add("plugin-configs", pcBad.length === 0, pcBad.length ? pcBad.join("; ") : `${pcCount} keys across ${Object.keys(manifest.pluginConfigs).length} plugins matched`);

  // 9. Keep Awake
  const kaOk = live.keepAwake && live.keepAwake.level === manifest.keepAwake.level && live.keepAwake.selection?.mode === manifest.keepAwake.hosts;
  add("keep-awake", Boolean(kaOk), kaOk ? `level=${live.keepAwake.level}, hosts=${live.keepAwake.selection?.mode}` : JSON.stringify(live.keepAwake));

  // 10. Director
  const dirBad = [];
  if (!live.director) dirBad.push("unavailable");
  else {
    for (const k of ["ping", "minutes", "learning", "discovery", "autonomous", "mode", "autoCompact", "autoCompactPercent", "usageGuard", "icon", "color"]) {
      if (!deepEqual(live.director[k], manifest.director[k])) dirBad.push(`${k}: got=${JSON.stringify(live.director[k])}`);
    }
    for (const ak of ["providerId", "model", "reasoningLevel"]) {
      if (!deepEqual(live.director.agent?.[ak], manifest.director.agent?.[ak])) dirBad.push(`agent.${ak}: got=${JSON.stringify(live.director.agent?.[ak])}`);
    }
  }
  add("director", dirBad.length === 0, dirBad.length ? dirBad.join("; ") : "14 non-personal fields matched");

  // 11. Snippets
  const snipKeys = new Set(live.snippets.map((s) => s.keyword));
  const missSnip = (manifest.snippets || []).filter((s) => !snipKeys.has(s.keyword)).map((s) => s.keyword);
  add("snippets", missSnip.length === 0, missSnip.length ? `missing=[${missSnip.join(",")}]` : `${(manifest.snippets || []).length}/${(manifest.snippets || []).length} present`);

  // 12. Registry Skills
  const regIds = new Set(live.skills.map((s) => s.registrySkillId).filter(Boolean));
  const missSkills = (manifest.skills || []).filter((id) => !regIds.has(id));
  add("registry-skills", missSkills.length === 0, missSkills.length ? `missing=[${missSkills.join(",")}]` : `${(manifest.skills || []).length}/${(manifest.skills || []).length} installed`);

  // 13. Ponytail
  const ptOk = live.ponytail && live.ponytail.defaultMode === manifest.ponytail.defaultMode;
  add("ponytail", Boolean(ptOk), ptOk ? `${live.ponytailPath} (defaultMode=${live.ponytail.defaultMode})` : JSON.stringify(live.ponytail));

  // 14. AGENTS.md Arabic rule
  if (!FLAGS.skipArabic) {
    const expNorm = (manifest.agentsMdArabicRule || "").replace(/\r\n/g, "\n").trim();
    const liveNorm = (live.agentsMd || "").replace(/\r\n/g, "\n").trim();
    add("agents-md-arabic-rule", liveNorm === expNorm, liveNorm === expNorm ? `${live.agentsPath} matched` : `${live.agentsPath} differs or missing`);
  } else {
    add("agents-md-arabic-rule", true, "skipped (--skip-arabic-instructions)");
  }

  // 15. Command Center defaults
  if (manifest.commandCenterDefaults) {
    const expCc = manifest.commandCenterDefaults;
    const expLoc = FLAGS.skipArabic ? "en" : expCc.locale;
    const ccBad = [];
    if (!live.commandCenterDefaults) ccBad.push("unavailable");
    else {
      if (live.commandCenterDefaults.locale !== expLoc) ccBad.push(`locale: got=${live.commandCenterDefaults.locale} expected=${expLoc}`);
      const byId = new Map((live.commandCenterDefaults.globalSeats || []).map((s) => [s.id, s]));
      for (const gs of expCc.globalSeats || []) {
        const ls = byId.get(gs.id);
        if (!ls) { ccBad.push(`seat ${gs.id}: missing`); continue; }
        for (const k of ["modelMode", "poolStrategy", "permissionMode", "modelPool"]) {
          if (!deepEqual(ls[k], gs[k])) ccBad.push(`${gs.id}.${k}: mismatch`);
        }
      }
    }
    add("command-center-defaults", ccBad.length === 0, ccBad.length ? ccBad.join("; ") : `locale=${expLoc}, ${(expCc.globalSeats || []).length} global seats matched`);
  }

  // 16. GitHub semver tracking check
  const srcNotes = [];
  const srcFails = [];
  for (const cp of customPlugins) {
    const found = live.plugins.find((p) => p.id === cp.id);
    if (!found) {
      srcFails.push(`${cp.id}: missing`);
      continue;
    }
    const src = String(found.source || "");
    if (src.startsWith("git:") && src.includes("github.com/")) {
      srcNotes.push(`${cp.id}=github-tracked`);
    } else if (src.startsWith("path:")) {
      if (FLAGS.strictGithubSources) srcFails.push(`${cp.id}: local path (${src})`);
      else srcNotes.push(`${cp.id}=local-dev-path`);
    } else {
      srcFails.push(`${cp.id}: unexpected source ${src}`);
    }
  }
  add("github-update-tracking", srcFails.length === 0, srcFails.length ? srcFails.join("; ") : srcNotes.join(", "));

  return { results, live };
}

function printReport(results) {
  console.log("\n=== Verification Summary ===");
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed += 1;
    console.log(`  [${r.ok ? "PASS" : "FAIL"}] ${r.category.padEnd(25)} ${r.detail}`);
  }
  console.log(`Result: ${results.length - failed}/${results.length} passed, ${failed} failed.`);
  return failed === 0;
}

function main() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`Missing setup-manifest.json at ${MANIFEST_PATH}`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const cli = locateRoomCli();
  if (!cli) {
    console.error("Could not find 'room-cli'. Ensure Cloudroom Desktop is installed and running.");
    process.exit(1);
  }
  const runRoom = makeRoomRunner(cli);
  const statusRes = runRoom(["status", "--json"]);
  if (statusRes.rc !== 0) {
    console.error(`Cloudroom server not reachable: ${statusRes.err || statusRes.out}`);
    process.exit(1);
  }
  const showRes = runRoom(["settings", "show", "--json"]);
  const showData = parseJsonSafe(showRes.out, {});
  const dataDir = showData.dataDir || path.join(os.homedir(), ".gui-cloudroom");
  console.log(`Cloudroom dataDir: ${dataDir} (packVersion=${manifest.meta?.packVersion})`);

  if (FLAGS.verifyOnly) {
    const { results } = verifyAgainstManifest(runRoom, manifest, dataDir);
    process.exit(printReport(results) ? 0 : 1);
  }

  if (FLAGS.dryRun) {
    const mode = FLAGS.syncUpdate ? "NON-DESTRUCTIVE SYNC UPDATE" : "CLEAN EXACT INSTALL";
    console.log(`\n=== DRY RUN (${mode} — no changes made) ===`);
    const { results } = verifyAgainstManifest(runRoom, manifest, dataDir);
    printReport(results);
    process.exit(0);
  }

  const customPlugins = getCustomPlugins(manifest);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.join(dataDir, "backups", `pre-setup-sync-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });
  console.log(`\n[1] Backing up current state to ${backupDir}`);
  fs.writeFileSync(path.join(backupDir, "settings-show.json"), showRes.out, "utf8");
  const bPl = runRoom(["plugin", "list", "--json"]);
  if (bPl.rc === 0) fs.writeFileSync(path.join(backupDir, "plugins.json"), bPl.out, "utf8");

  if (!FLAGS.syncUpdate && !FLAGS.skipRemovePlugins) {
    console.log("\n[2] Removing ALL pre-existing non-builtin plugins to avoid conflicts...");
    const livePlugins = normalizePlugins(parseJsonSafe(runRoom(["plugin", "list", "--json"]).out, []));
    for (const p of livePlugins.filter((x) => x.provenance !== "builtin")) {
      console.log(`  Removing ${p.id}...`);
      ensureOk(runRoom(["plugin", "remove", p.id, "--json"]), `remove ${p.id}`);
    }
  } else if (FLAGS.syncUpdate) {
    console.log("\n[2] Non-destructive sync: updating existing plugins in-place...");
    runRoom(["plugin", "update", "--all", "--yes"], { timeout: 300_000 });
  }

  if (!FLAGS.syncUpdate && !FLAGS.noSetupApply && fs.existsSync(EXPORT_PATH)) {
    console.log("\n[3] Running 'room-cli setup apply' (approve in Cloudroom Desktop if prompted)...");
    let target = EXPORT_PATH;
    let tmp = null;
    if (FLAGS.skipArabic) {
      const copy = JSON.parse(fs.readFileSync(EXPORT_PATH, "utf8"));
      if (copy.instructions && typeof copy.instructions === "object") delete copy.instructions.global;
      tmp = path.join(PACK_DIR, ".tmp-setup-export.json");
      fs.writeFileSync(tmp, JSON.stringify(copy, null, 2), "utf8");
      target = tmp;
    }
    try {
      const sa = runRoom(["setup", "apply", target, "--json"], { timeout: 300_000 });
      if (sa.rc !== 0) console.warn(`  [WARN] setup apply returned ${sa.rc}; continuing step-by-step.`);
    } finally {
      if (tmp && fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  }

  if (manifest.meta?.marketplaceSource) {
    console.log(`\n[4] Ensuring custom marketplace: ${manifest.meta.marketplaceSource}`);
    runRoom(["marketplace", "add", manifest.meta.marketplaceSource]);
  }

  console.log(`\n[5] Ensuring ${manifest.plugins.catalog.length} catalog + ${customPlugins.length} GitHub custom plugins...`);
  const curList = normalizePlugins(parseJsonSafe(runRoom(["plugin", "list", "--json"]).out, []));
  for (const cp of manifest.plugins.catalog) {
    const existing = curList.find((p) => p.id === cp.id);
    if (existing) {
      if (!existing.enabled) ensureOk(runRoom(["plugin", "enable", cp.id]), `enable ${cp.id}`);
      continue;
    }
    let inst = runRoom(["plugin", "install", cp.catalogRef, "--yes", "--json"], { timeout: 240_000 });
    if (inst.rc !== 0 && cp.directSource) {
      const args = ["plugin", "install", cp.directSource];
      if (cp.subdirectory) args.push("--subdirectory", cp.subdirectory);
      if (cp.tagPrefix) args.push("--tag-prefix", cp.tagPrefix);
      args.push("--yes", "--json");
      inst = runRoom(args, { timeout: 240_000 });
    }
    ensureOk(inst, `install ${cp.id}`);
  }
  for (const gh of customPlugins) {
    const existing = curList.find((p) => p.id === gh.id);
    if (existing) {
      if (!existing.enabled) ensureOk(runRoom(["plugin", "enable", gh.id]), `enable ${gh.id}`);
      continue;
    }
    console.log(`  Installing ${gh.id} from GitHub (${gh.source})...`);
    ensureOk(runRoom(["plugin", "install", gh.source, "--yes", "--json"], { timeout: 240_000 }), `install ${gh.id}`);
  }

  console.log("\n[6] Syncing builtin states, settings, experiments, theme, and UI prefs...");
  const afterPl = normalizePlugins(parseJsonSafe(runRoom(["plugin", "list", "--json"]).out, []));
  const expEn = new Set(manifest.plugins.builtinEnabled);
  for (const bp of afterPl.filter((p) => p.provenance === "builtin")) {
    const want = expEn.has(bp.id);
    if (want && !bp.enabled) ensureOk(runRoom(["plugin", "enable", bp.id]), `enable ${bp.id}`);
    else if (!want && bp.enabled) ensureOk(runRoom(["plugin", "disable", bp.id]), `disable ${bp.id}`);
  }
  const liveShow = parseJsonSafe(runRoom(["settings", "show", "--json"]).out, {});
  for (const [k, v] of Object.entries(manifest.generalSettings)) {
    if (!deepEqual(liveShow.generalSettings?.[k], v)) ensureOk(runRoom(["settings", "general", k, formatCliValue(v)]), `general.${k}`);
  }
  for (const [k, v] of Object.entries(manifest.experiments)) {
    if (!deepEqual(liveShow.experiments?.[k], v)) ensureOk(runRoom(["settings", "experiment", k, v ? "true" : "false"]), `experiment.${k}`);
  }
  ensureOk(runRoom(["theme", "set", manifest.theme.themeId, "--favicon-color", manifest.theme.faviconColor]), "theme.set");
  const liveUi = normalizeUiPrefs(parseJsonSafe(runRoom(["settings", "ui", "list", "--json"]).out, {}));
  for (const [k, v] of Object.entries(manifest.uiPreferences)) {
    if (!deepEqual(liveUi[k], v)) ensureOk(runRoom(["settings", "ui", "set", k, formatCliValue(v)]), `ui.${k}`);
  }

  console.log("\n[7] Syncing plugin configs, Command Center defaults, Keep-Awake, Director, Snippets, Skills, Ponytail & AGENTS.md...");
  const toReload = new Set();
  for (const [pid, expCfg] of Object.entries(manifest.pluginConfigs)) {
    const liveCfg = normalizePluginConfig(parseJsonSafe(runRoom(["plugin", "config", pid, "--json"]).out, {}));
    for (const [k, v] of Object.entries(expCfg)) {
      if (FLAGS.skipArabic && isArabicOptional(manifest, pid, k)) continue;
      if (!deepEqual(liveCfg[k], v)) {
        if (ensureOk(runRoom(["plugin", "config", pid, "set", k, formatCliValue(v)]), `config.${pid}.${k}`)) {
          toReload.add(pid);
        }
      }
    }
  }
  for (const pid of toReload) ensureOk(runRoom(["plugin", "reload", pid, "--json"]), `reload ${pid}`);

  if (manifest.commandCenterDefaults) {
    const tmpCc = path.join(PACK_DIR, ".tmp-cc-defaults.json");
    fs.writeFileSync(
      tmpCc,
      JSON.stringify({ locale: FLAGS.skipArabic ? "en" : manifest.commandCenterDefaults.locale, globalSeats: manifest.commandCenterDefaults.globalSeats || [] }, null, 2),
      "utf8",
    );
    try {
      ensureOk(runRoom(["command-center", "apply-defaults", "--file", tmpCc]), "command-center.apply-defaults");
    } finally {
      if (fs.existsSync(tmpCc)) fs.unlinkSync(tmpCc);
    }
  }

  ensureOk(runRoom(["keep-awake", "level", manifest.keepAwake.level, "--json"]), "keep-awake.level");
  ensureOk(runRoom(["keep-awake", "hosts", manifest.keepAwake.hosts, "--json"]), "keep-awake.hosts");
  for (const [dk, dv] of [
    ["mode", manifest.director.mode],
    ["ping", manifest.director.ping ? "on" : "off"],
    ["minutes", String(manifest.director.minutes)],
    ["learning", manifest.director.learning ? "on" : "off"],
    ["discovery", manifest.director.discovery ? "on" : "off"],
    ["autonomous", manifest.director.autonomous ? "on" : "off"],
    ["compact", manifest.director.autoCompact ? String(manifest.director.autoCompactPercent) : "off"],
    ["guard", manifest.director.usageGuard],
    ["icon", manifest.director.icon],
    ["color", manifest.director.color],
    ["provider", `${manifest.director.agent.providerId} ${manifest.director.agent.model}`],
    ["effort", manifest.director.agent.reasoningLevel],
  ]) {
    runRoom(["director", "set", dk, dv]);
  }

  const liveSnips = parseJsonSafe(runRoom(["snippets", "list", "--json"]).out, []);
  const snipMap = new Map((Array.isArray(liveSnips) ? liveSnips : []).map((s) => [s.keyword, s]));
  for (const sn of manifest.snippets || []) {
    let entry = snipMap.get(sn.keyword);
    if (!entry && runRoom(["snippets", "create", "--name", sn.name, "--text", sn.text, "--keyword", sn.keyword]).rc === 0) {
      const ref = parseJsonSafe(runRoom(["snippets", "list", "--json"]).out, []);
      entry = (Array.isArray(ref) ? ref : []).find((s) => s.keyword === sn.keyword);
    }
    if (entry?.id && !entry.pinned && (manifest.pinnedSnippetKeywords || []).includes(sn.keyword)) {
      runRoom(["snippets", "pin", entry.id]);
    }
  }

  const liveSkillsRaw = parseJsonSafe(runRoom(["skill", "list", "--json"]).out, {});
  const liveReg = new Set((liveSkillsRaw?.skills || []).map((s) => s.registrySkillId).filter(Boolean));
  for (const regId of manifest.skills || []) {
    if (!liveReg.has(regId)) runRoom(["skill", "install", regId, "--yes"], { timeout: 120_000 });
  }

  const ptPath = getPonytailConfigPath();
  fs.mkdirSync(path.dirname(ptPath), { recursive: true });
  fs.writeFileSync(ptPath, JSON.stringify(manifest.ponytail, null, 2) + "\n", "utf8");

  if (!FLAGS.skipArabic && manifest.agentsMdArabicRule) {
    fs.writeFileSync(path.join(dataDir, "AGENTS.md"), manifest.agentsMdArabicRule + "\n", "utf8");
  }

  console.log("\n[8] Running 16-point parity verification...");
  const { results } = verifyAgainstManifest(runRoom, manifest, dataDir);
  const ok = printReport(results);
  console.log(`\nBackup saved at: ${backupDir}`);
  process.exit(ok ? 0 : 1);
}

main();
