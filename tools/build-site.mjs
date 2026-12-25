#!/usr/bin/env node
/* Get one KPR app's website ready for the Amplify build.
 *
 *     node tools/build-site.mjs --app <repo> [--site <folder in it>] [--home <address>]
 *
 * The code in the repos still runs as it is on GitHub Pages with Firebase. The copy
 * made here is the Amplify one, in <repo>/dist (KPR Apps: server/public). The same
 * file is in every app's repo; change it in kprapps and copy it over.
 *   - Firebase's scripts are replaced by core/kpr-base.js (KPR Apps' own sign-in and
 *     database), and Supabase's by core/kpr-media.js;
 *   - core.kprapps.online becomes <home>/core, and Supabase's functions <home>/api.
 * --home is KPR Apps' address: left out for KPR Apps itself. Also KPR_HOME_URL.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map((x) => { const [k, ...v] = x.trim().split(" "); return [k, v.join(" ")]; }));
const repo = path.resolve(args.app || "."), from = path.join(repo, args.site || ""), isHome = fs.existsSync(path.join(repo, "core/kpr-base.js"));
const out = path.join(repo, isHome ? "server/public" : "dist");
const home = (args.home || process.env.KPR_HOME_URL || "").replace(/\/+$/, "");
if (!isHome && !/^https:\/\//.test(home)) throw new Error("Which KPR Apps does this app belong to? Set KPR_HOME_URL to its address.");
const SKIP = new Set([".git", ".github", ".claude", ".vercel", "node_modules", "server", "supabase", "migrations", "tools", "CNAME", "test", "dist"]);
const NOT = /\.(md|docx|bat|patch|sql|rules|sh|py)$|^(amplify\.jsonc|firebase\.json|storage-cors\.json|\.gitignore|\.firebaserc|firestore\.indexes\.json|package(-lock)?\.json)$/;

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const top of fs.readdirSync(from)) {
  if (top === ".git" || top === "server" || (!args.site && SKIP.has(top)) || NOT.test(top)) continue;
  fs.cpSync(path.join(from, top), path.join(out, top), { recursive: true, filter: (f) => !NOT.test(path.basename(f)) });
}

// KPR Apps' own test site sends people to the other apps' test sites, not the live
// ones. The page itself tells which site it is on, by its address.
if (isHome) {
  const { home: site, links } = JSON.parse(fs.readFileSync(path.join(repo, "server/site.json"), "utf8")).test;
  const f = path.join(out, "shared/kpr-apps.js"), core = path.join(out, "core/kpr-core.js"), NOTES = "https://notes.kprapps.online";
  fs.writeFileSync(f, `if (location.origin === ${JSON.stringify(site)}) window.KPR_TEST_LINKS = ${JSON.stringify(links)};\n` + fs.readFileSync(f, "utf8"));
  const was = fs.readFileSync(core, "utf8"), line = `const NOTES_URL = "${NOTES}/";`;
  if (!was.includes(line)) throw new Error("core/kpr-core.js: NOTES_URL moved");
  fs.writeFileSync(core, was.replace(line, `const NOTES_URL = new URL(HERE).origin === ${JSON.stringify(site)} ? "${links[NOTES]}/" : "${NOTES}/";`));
}

const found = { firebase: 0, functions: 0 };
const all = fs.readdirSync(out, { recursive: true }).map((f) => path.join(out, f)).filter((f) => fs.statSync(f).isFile());
// A page's ?v= links get a stamp of what the files hold, so a new build is seen at once.
const hash = crypto.createHash("sha256");
for (const f of all.sort()) if (/\.(js|css)$/.test(f)) hash.update(fs.readFileSync(f));
const stamp = hash.digest("hex").slice(0, 8);

for (const f of all) {
  if (!/\.(html|js|css|webmanifest|json)$/.test(f) || /[\\/]vendor[\\/]|amplifygen3-/.test(f)) continue;
  if (/[\\/]core[\\/]kpr-(base|media)\.js$/.test(f)) continue;
  let s = fs.readFileSync(f, "utf8");
  const was = s;
  if (f.endsWith(".html")) {
    let done = false;
    s = s.replace(/[ \t]*<script\b[^>]*src=["']https:\/\/www\.gstatic\.com\/firebasejs\/[^"']+["'][^>]*><\/script>[ \t]*\n?/g, () => {
      found.firebase++;
      if (done) return "";
      done = true;
      return `<script src="${home}/core/kpr-base.js?v=${stamp}"></script>\n`;
    });
    s = s.replace(/[ \t]*<script\b[^>]*src=["']https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/[^"']+["'][^>]*><\/script>[ \t]*\n?/g, "");
    s = s.replace(/https:\/\/core\.kprapps\.online\/kpr-supabase\.js/g, `${home}/core/kpr-media.js`);
    s = s.replace(/<link\b[^>]*gstatic\.com[^>]*firebase[^>]*>\s*/g, "");
    if (isHome) s = s.replace(/((?:src|href)="[^"]+\.(?:js|css)\?v=[\d.]+)(?=")/g, `$1-${stamp}`);
  }
  // Pages that load Firebase from a script (Workflow).
  s = s.replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-[a-z]+-compat\.js/g, () => { found.firebase++; return `${home}/core/kpr-base.js?v=${stamp}`; });
  s = s.replace(/https:\/\/core\.kprapps\.online\/kpr-icon\.svg/g, `${home}/shared/kpr-icon.svg`).replace(/https:\/\/core\.kprapps\.online\//g, `${home}/core/`);
  s = s.replace(/https:\/\/ai\.kprapps\.online\/kpr-ai\.js/g, `${home}/ai/kpr-ai.js`).replace(/https:\/\/ai\.kprapps\.online(?=\/?["'`])/g, `${home}/ai`);
  s = s.replace(/https:\/\/ctcfyyvfclmohokgckkm\.supabase\.co\/functions\/v1\//g, () => { found.functions++; return `${home}/api/`; });
  // On a test site, "back to KPR Apps" and the like stay on the test site.
  if (home && home !== "https://kprapps.online") s = s.replace(/https:\/\/kprapps\.online(?=[/"'`])/g, home);
  if (s !== was) fs.writeFileSync(f, s);
}
const left = all.filter((f) => fs.existsSync(f) && /\.(html|js)$/.test(f) && !/[\\/]core[\\/]|sw\.js$/.test(f)).filter((f) => /gstatic\.com\/firebasejs|\.supabase\.co\/functions|https:\/\/core\.kprapps\.online\//.test(fs.readFileSync(f, "utf8")));
if (left.length) throw new Error("Still on Firebase or Supabase: " + left.map((f) => path.relative(out, f)).join(", "));
if (!found.firebase) throw new Error("No page loads Firebase: is this the right folder?");
if (isHome) {
  fs.mkdirSync(path.join(repo, "server/generated"), { recursive: true });
  fs.copyFileSync(path.join(out, "404.html"), path.join(repo, "server/generated/404.html"));
}
console.log(`Ready for Amplify: ${all.length} files, ${found.firebase} Firebase scripts and ${found.functions} server addresses replaced${home ? ", home " + home : ""}`);
