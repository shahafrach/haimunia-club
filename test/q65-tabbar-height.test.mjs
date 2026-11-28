// Q-65 (owner, installed iPhone, 3.21.0): the bottom tab bar was taller on רישום than elsewhere. The bar's size is
// pinned by id for every tab and screen: exactly 68px + the safe area (height and max-height), nothing inside can
// grow it (overflow hidden), and the safe area is bottom padding so the labels sit above the home indicator.
// The real-layout check is scripts/browser-check/tabbar-height.mjs (installed-iPhone emulation, all five tabs).
import { test } from "node:test";
import assert from "node:assert";
import fs from "node:fs";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("#bottomTabBar is exactly 68px + safe area on every tab, never taller", () => {
  const m = html.match(/\n  #bottomTabBar\{([^}]*)\}/);
  assert.ok(m, "one rule by id");
  const r = m[1];
  for (const decl of [
    "height:calc(68px + env(safe-area-inset-bottom,0px))",
    "max-height:calc(68px + env(safe-area-inset-bottom,0px))",
    "padding-block:0 env(safe-area-inset-bottom,0px)",
    "overflow:hidden",
    "box-sizing:border-box",
  ]) assert.ok(r.includes(decl), decl);
  assert.ok(html.indexOf("\n  #bottomTabBar{") > html.indexOf("  body[data-scene] .tabbar{"), "after the scene rule it settles");
});
