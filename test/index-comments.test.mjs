// Q-76: index.html's comments live in docs/index-notes.md. Half the page was comments (126 KB of 260 KB), all parsed
// before the first paint; moving them out took the lab's Lighthouse median from about 87 to 90. This keeps them out:
// the page's own comments (HTML, and CSS inside <style>) stay under 2 KB in total. Write the why in the notes file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(root, "index.html"), "utf8");
const LIMIT = 2048;

function commentBytes(src) {
  let total = 0;
  const found = [];
  for (const m of src.matchAll(/<!--[\s\S]*?-->/g)) { total += m[0].length; found.push(m[0].slice(0, 60)); }
  for (const block of src.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const m of block[1].matchAll(/\/\*[\s\S]*?\*\//g)) { total += m[0].length; found.push(m[0].slice(0, 60)); }
  }
  return { total, found };
}

test("index.html keeps its comments under 2 KB; the notes are in docs/index-notes.md", () => {
  const { total, found } = commentBytes(html);
  assert.ok(total <= LIMIT, `index.html has ${total} bytes of comments (limit ${LIMIT}). Move them to docs/index-notes.md. First: ${found.slice(0, 3).join(" | ")}`);
  assert.ok(existsSync(path.join(root, "docs/index-notes.md")), "the notes file is there");
});

test("the counter itself sees both kinds", () => {
  assert.equal(commentBytes("<p><!-- 12 --></p><style>a{}/* 34 */</style>").total, "<!-- 12 -->".length + "/* 34 */".length);
});
