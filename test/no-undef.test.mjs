// Q-84: no name the app uses is undefined. Q-83 found NET_FAIL deleted in 5a04865 while four places still used it,
// which froze sign-in on "רגע…" for good. ESLint's no-undef over every script index.html loads, and sw.js; names one
// script takes from another are listed in scripts/shared-globals.mjs and each must still be declared where it says.
// Inline "eslint-disable" comments are ignored (eslint.config.mjs, noInlineConfig): nothing in the app can mute this.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { SHARED } from "../scripts/shared-globals.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(root, "index.html"), "utf8");
const SCRIPTS = [...html.matchAll(/<script\b[^>]*\bsrc="\.\/([^"]+\.js)"/g)].map((m) => m[1]).filter((f) => !f.startsWith("vendor/"));

test("every script the page loads, and sw.js, has no undefined name", async () => {
  assert.ok(SCRIPTS.includes("app.js") && SCRIPTS.includes("src/connect.js") && SCRIPTS.length >= 14, SCRIPTS.join(" "));
  const eslint = new ESLint({ cwd: root });
  const results = await eslint.lintFiles([...SCRIPTS, "sw.js"]);
  const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${path.relative(root, r.filePath)}:${m.line} ${m.message}`));
  assert.deepEqual(errors, [], errors.join("\n"));
});

test("each shared name is still declared in the file scripts/shared-globals.mjs names", () => {
  const missing = [];
  for (const [file, names] of Object.entries(SHARED)) {
    const src = readFileSync(path.join(root, file), "utf8");
    for (const n of names) {
      const e = n.replace(/[$]/g, "\\$");
      const pats = [`^(?:async\\s+)?function\\s+${e}\\b`, `^(?:const|let|var)\\s+${e}\\b`, `^(?:const|let|var)\\s+[^;\\n]*,\\s*${e}\\s*=`, `\\b(?:global|window)\\.${e}\\s*=`, `^(?:const|let|var)\\s*\\{[^}]*\\b${e}\\b[^}]*\\}\\s*=`];
      if (!pats.some((p) => new RegExp(p, "m").test(src))) missing.push(`${n} (${file})`);
    }
  }
  assert.deepEqual(missing, [], "listed as shared but no longer declared: " + missing.join(", "));
});

test("the guard catches the Q-83 kind of bug, and an inline disable cannot mute it", async () => {
  const eslint = new ESLint({ cwd: root });
  const [r] = await eslint.lintText('function f(e) { return e ? NET_FAIL_GONE : ""; } // eslint-disable-line no-undef\nf();\n', { filePath: path.join(root, "src/connect.js") });
  assert.ok(r.messages.some((m) => m.ruleId === "no-undef" && /NET_FAIL_GONE/.test(m.message)), JSON.stringify(r.messages));
});
