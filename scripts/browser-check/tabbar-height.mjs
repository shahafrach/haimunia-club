#!/usr/bin/env node
// Q-65 (owner, installed iPhone, 3.21.0): the bottom tab bar was taller on רישום than on התקדמות. This check runs
// the app as an installed iPhone would see it, as far as Chromium can: the served page's env(safe-area-inset-*) is
// rewritten to 34px/59px, (display-mode: standalone) matches in CSS and in matchMedia, navigator.standalone is true,
// an iPhone user agent, 393x852, and the root text at iOS's 17px (and a larger Dynamic Type size). On every tab -
// רישום empty and with a movement chosen included - #bottomTabBar must be exactly 68px + the safe area, and the
// labels must sit in the 68px above the home indicator. Local only: lib/mockCloud.mjs aborts anything off-origin.
import { chromium } from "playwright";
import { resolveLocalOnlyTarget } from "./lib/target.mjs";
import { consoleErrorCollector, dismissWelcomeModal } from "./lib/actions.mjs";
import { installMockCloud } from "./lib/mockCloud.mjs";

let failed = false;
function check(label, ok, detail = "") { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failed = true; }
const SAFE_BOTTOM = 34, SAFE_TOP = 59, WANT = 68 + SAFE_BOTTOM;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const SHOTS = process.env.SHOTS || "";
const target = await resolveLocalOnlyTarget();
console.log(`Target: ${target.url} (local static server, installed-iPhone emulation)`);
const browser = await chromium.launch();

for (const rootPx of [17, 23]) {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, userAgent: UA, locale: "he-IL" });
  const page = await context.newPage();
  const errors = await consoleErrorCollector(page);
  await installMockCloud(page);
  await page.route(/\/(index\.html)?(\?[^/]*)?$/, async (route) => {
    const res = await route.fetch();
    const body = (await res.text())
      .replace(/env\(\s*safe-area-inset-bottom\s*(,\s*0(px)?)?\s*\)/g, `${SAFE_BOTTOM}px`)
      .replace(/env\(\s*safe-area-inset-top\s*(,\s*0(px)?)?\s*\)/g, `${SAFE_TOP}px`)
      .replace(/\(display-mode:\s*standalone\)/g, "(min-width: 1px)")
      .replace("</head>", `<style>html{font-size:${rootPx}px !important}</style></head>`);
    await route.fulfill({ response: res, body, headers: { ...res.headers(), "content-type": "text/html; charset=utf-8" } });
  });
  // app.js reads the safe areas through an inline env() too (the layout probe): rewritten the same way, or the
  // probe sees 0/0 and reports a header "too low" that is only this emulation.
  await page.route(/\/app\.js(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = (await res.text())
      .replace(/env\(\s*safe-area-inset-bottom\s*(,\s*0(px)?)?\s*\)/g, `${SAFE_BOTTOM}px`)
      .replace(/env\(\s*safe-area-inset-top\s*(,\s*0(px)?)?\s*\)/g, `${SAFE_TOP}px`);
    await route.fulfill({ response: res, body, headers: { ...res.headers(), "content-type": "text/javascript" } });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { get: () => true });
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q));
  });
  await page.goto(target.url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#app", { state: "visible", timeout: 15000 });
  await dismissWelcomeModal(page);
  await page.evaluate(() => { if (window.haimuniaConnect) window.haimuniaConnect.close(); document.querySelectorAll(".modal-overlay.open").forEach((o) => o.classList.remove("open")); window.render(); });

  const measure = () => page.evaluate(() => {
    const bar = document.getElementById("bottomTabBar"), r = bar.getBoundingClientRect();
    const labels = [...bar.querySelectorAll(".tabbtn > span:last-child")].filter((l) => l.getBoundingClientRect().width > 2);
    const lowest = Math.max(0, ...labels.map((l) => l.getBoundingClientRect().bottom));
    return { h: Math.round(r.height), bottom: Math.round(r.bottom), labelsBottom: Math.round(lowest), vh: innerHeight };
  });
  const seen = {};
  for (const tab of ["add", "history", "calendar", "wod", "club"]) {
    const ok = await page.evaluate((t) => { const b = document.querySelector(`#bottomTabBar [data-tab="${t}"]`); if (!b) return false; b.click(); return true; }, tab);
    if (!ok) continue;
    await page.waitForTimeout(200);
    seen[tab] = await measure();
    if (SHOTS && rootPx === 17 && (tab === "add" || tab === "history")) await page.screenshot({ path: `${SHOTS}/q65-${tab}.png` });
  }
  await page.evaluate(() => { document.querySelector('#bottomTabBar [data-tab="add"]').click(); window.choosePickedMovement("back-squat"); window.render(); });
  await page.waitForTimeout(200);
  seen["add+movement"] = await measure();

  const heights = Object.entries(seen).map(([k, v]) => `${k}:${v.h}`).join(" ");
  check(`[root ${rootPx}px] the tab bar is ${WANT}px (68 + safe area) on every tab`, Object.values(seen).every((v) => v.h === WANT), heights);
  check(`[root ${rootPx}px] it sits on the screen's bottom edge`, Object.values(seen).every((v) => v.bottom === v.vh), JSON.stringify(Object.values(seen).map((v) => v.bottom)));
  const low = Object.entries(seen).filter(([, v]) => v.labelsBottom > v.vh - SAFE_BOTTOM).map(([k, v]) => `${k}:${v.labelsBottom}`);
  check(`[root ${rootPx}px] the labels sit above the home indicator`, low.length === 0, low.join(" "));
  check(`[root ${rootPx}px] no console errors, nothing left the origin`, errors.length === 0 && page.__foreignRequests.length === 0, errors.concat(page.__foreignRequests).join(" | "));
  const lp = page.__errorReports.filter((r) => r.p_name === "LayoutProbe");
  check(`[root ${rootPx}px] the layout probe sees nothing wrong`, lp.length === 0, lp.map((r) => r.p_message).join(" | "));
  await context.close();
}
await browser.close();
await target.close();
if (failed) { console.log("\nFAILED"); process.exit(1); }
console.log("\nAll tab bar height checks passed.");
