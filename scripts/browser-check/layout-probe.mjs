#!/usr/bin/env node
// Q-67: the layout probe (app.js measureLayout / scheduleLayoutProbe, src/errors.js reportLayout). Run as an
// installed iPhone as far as Chromium can (safe-area env() rewritten in the page and in app.js, standalone,
// iPhone UA, 393x852). A healthy layout must send nothing. With the owner's reported fault injected - the page
// shifted 90px down and a band over the tab labels - the probe must send exactly one LayoutProbe report per tab,
// with the numbers that show it. Every request to the usage host is caught here and answered locally: nothing is
// sent anywhere.
// Q-69: the fault the Q-67 probe could not see - the layout viewport itself shorter than the screen (screen
// 393x852, viewport 393x752). checkViewport must find the 100px gap, try to put it back (Chromium cannot shrink a
// real layout viewport, so here neither try helps: fx3), take the relayout class off again, and report it once per
// tab with the gap first.
import { chromium } from "playwright";
import { resolveLocalOnlyTarget } from "./lib/target.mjs";
import { dismissWelcomeModal } from "./lib/actions.mjs";

let failed = false;
function check(label, ok, detail = "") { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failed = true; }
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const SAFE = (t) => t.replace(/env\(\s*safe-area-inset-bottom\s*(,\s*0(px)?)?\s*\)/g, "34px").replace(/env\(\s*safe-area-inset-top\s*(,\s*0(px)?)?\s*\)/g, "59px");
const FAULT = "<style>#app{ transform:translateY(90px); } #bottomNavWrap::after{ content:''; position:fixed; left:0; right:0; bottom:0; height:60px; background:var(--surface); z-index:31; pointer-events:auto; }</style>";
// pointer-events:auto: since Q-77 the bottom wrapper takes no taps itself (only its children do), so a cover that
// stands for "something over the labels that takes the tap" says so.
const target = await resolveLocalOnlyTarget();
console.log(`Target: ${target.url} (local static server, installed-iPhone emulation)`);
const browser = await chromium.launch();

async function run({ fault, standalone = true, height = 852 }) {
  const context = await browser.newContext({ viewport: { width: 393, height }, screen: { width: 393, height: 852 }, isMobile: true, hasTouch: true, userAgent: UA, locale: "he-IL" });
  const page = await context.newPage();
  const sent = [];
  const foreign = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
    const u = route.request().url();
    // Only the layout probe's own reports: the Q-70 invite check (HandoffProbe) uses the same endpoint.
    if (/client_error_report/.test(u)) { const r = JSON.parse(route.request().postData() || "{}"); if (r.p_name === "LayoutProbe") sent.push(r); }
    else foreign.push(u);
    await route.fulfill({ status: 204, body: "" });
  });
  await page.route(/\/(index\.html)?(\?[^/]*)?$/, async (route) => {
    const res = await route.fetch();
    let body = SAFE(await res.text());
    if (standalone) body = body.replace(/\(display-mode:\s*standalone\)/g, "(min-width: 1px)");
    if (fault) body = body.replace("</head>", FAULT + "</head>");
    await route.fulfill({ response: res, body, headers: { ...res.headers(), "content-type": "text/html; charset=utf-8" } });
  });
  await page.route(/\/app\.js(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: SAFE(await res.text()), headers: { ...res.headers(), "content-type": "text/javascript" } });
  });
  if (standalone) await page.addInitScript(() => { Object.defineProperty(navigator, "standalone", { get: () => true }); });
  await page.goto(target.url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#app", { state: "visible", timeout: 15000 });
  await dismissWelcomeModal(page);
  await page.evaluate(() => { if (window.haimuniaConnect) window.haimuniaConnect.close(); document.querySelectorAll(".modal-overlay.open").forEach((o) => o.classList.remove("open")); window.render(); });
  await page.waitForTimeout(1400);
  await page.evaluate(() => document.querySelector('#bottomTabBar [data-tab="history"]').click());
  await page.waitForTimeout(1400);
  await page.evaluate(() => document.querySelector('#bottomTabBar [data-tab="add"]').click()); // back: no second report
  await page.waitForTimeout(1400);
  const relayoutLeft = await page.evaluate(() => document.documentElement.classList.contains("vp-relayout"));
  // Q-77: the viewport goes 100px short and back (the keyboard, a resume), then the app comes back to the front.
  // On every tab the bar's bottom must be the viewport's bottom.
  let afterResize = null;
  if (standalone && !fault && height === 852) {
    await page.setViewportSize({ width: 393, height: 752 });
    await page.waitForTimeout(300);
    await page.setViewportSize({ width: 393, height: 852 });
    await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pageshow")); });
    await page.waitForTimeout(600);
    afterResize = {};
    for (const t of ["add", "history", "calendar", "wod", "club"]) {
      const r = await page.evaluate((tab) => {
        const b = document.querySelector(`#bottomTabBar [data-tab="${tab}"]`);
        if (!b) return null;
        b.click();
        return new Promise((res) => setTimeout(() => res(Math.round(document.getElementById("bottomTabBar").getBoundingClientRect().bottom) - innerHeight), 250));
      }, t);
      if (r !== null) afterResize[t] = r;
    }
  }
  await context.close();
  return { sent, foreign, relayoutLeft, afterResize };
}

const healthy = await run({ fault: false });
check("installed, healthy layout: nothing is sent", healthy.sent.length === 0, JSON.stringify(healthy.sent.map((s) => s.p_message)));
check("Q-77: after the viewport goes 100px short and back and the app resumes, the tab bar sits on the bottom edge of every tab",
  !!healthy.afterResize && Object.keys(healthy.afterResize).length >= 4 && Object.values(healthy.afterResize).every((d) => d === 0), JSON.stringify(healthy.afterResize));
const broken = await run({ fault: true });
const screens = broken.sent.map((s) => s.p_screen).sort().join(",");
check("installed, the reported fault: one report per tab, not more", screens === "add,history", screens);
const r = broken.sent[0] || {};
check("the report is a LayoutProbe 'error' from app.js, within the server's limits",
  r.p_kind === "error" && r.p_name === "LayoutProbe" && r.p_file === "app.js" && /^[0-9a-f]{8}$/.test(r.p_fp || "") && (r.p_message || "").length <= 200 && /^[\x20-\x7E]*$/.test(r.p_message || ""), JSON.stringify(r));
check("it carries the numbers: the 90px shift, the safe areas, what covers the labels, and why",
  / ap90\//.test(r.p_message) && / sa59\/34 /.test(r.p_message) && / hitbottomNavWrap /.test(r.p_message) && / whyhc$/.test(r.p_message), r.p_message);
const short = await run({ fault: false, height: 752 });
const shortScreens = short.sent.map((s) => s.p_screen).sort().join(",");
check("Q-69: installed, viewport 100px shorter than the screen: one report per tab", shortScreens === "add,history", shortScreens);
const q = short.sent[0] || {};
check("Q-69: the report leads with the gap, the screen, the event and the outcome, and says why v",
  /^g100 sc393x852 ae\S+ ls\S+ ev\S+ fx3 v393x752 /.test(q.p_message || "") && / why\S*v$/.test(q.p_message || "") && q.p_message.length <= 200, q.p_message);
check("Q-69: the forced relayout leaves no class behind", short.relayoutLeft === false);
const browserTab = await run({ fault: true, standalone: false });
check("in a browser tab (not installed) the probe does not run", browserTab.sent.length === 0, String(browserTab.sent.length));
check("nothing else left the origin unanswered", [healthy, broken, short, browserTab].every((x) => x.foreign.every((u) => /supabase\.co/.test(u))), [healthy, broken, short, browserTab].flatMap((x) => x.foreign).join(" "));
await browser.close();
await target.close();
if (failed) { console.log("\nFAILED"); process.exit(1); }
console.log("\nAll layout probe checks passed.");
