#!/usr/bin/env node
// Q-79: a member must never see the "הצטרפות למועדון" join card, not even for a moment while the session and the
// club load (owner, iPhone, 3.23.2: it flashed on רישום on open). A signed-in member whose club takes 3 s to
// load is watched every 40 ms from the first paint on רישום and on the מועדון tab: the card never appears, and the
// club fills in. A signed-in device NOT in a club, and a guest who never connected, still get the card.
// Local only: the Supabase client is a fake set before the app loads (as in club-and-progress.mjs) and
// lib/mockCloud.mjs aborts anything that leaves the origin.
import { chromium } from "playwright";
import { resolveLocalOnlyTarget } from "./lib/target.mjs";
import { consoleErrorCollector } from "./lib/actions.mjs";
import { installMockCloud } from "./lib/mockCloud.mjs";

let failed = false;
function check(label, ok, detail = "") { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failed = true; }
const target = await resolveLocalOnlyTarget();
console.log(`Target: ${target.url} (local static server)`);
const browser = await chromium.launch();

function fakeSupabase({ inClub, delayMs }) {
  const member = inClub ? [{ club_id: "c1", role: "member", share_defaults: {}, clubs: { name: "האימוניה" } }] : [];
  window.supabase = {
    createClient: () => {
      const result = (table) => {
        if (table === "circle_members") return new Promise((r) => setTimeout(() => r({ data: member, error: null }), delayMs));
        return { data: [], error: null };
      };
      const query = (table) => {
        const q = {};
        for (const m of ["select", "eq", "order", "limit", "lt", "in", "is", "neq", "gte", "lte", "range", "update", "upsert", "insert", "delete"]) q[m] = () => q;
        q.maybeSingle = async () => ({ data: { display_name: "בדיקה", emoji: "💪" }, error: null });
        q.single = q.maybeSingle;
        q.then = (ok, no) => Promise.resolve(result(table)).then(ok, no);
        return q;
      };
      return {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: "u1", is_anonymous: false } } } }),
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
          signOut: async () => ({}),
        },
        rpc: async () => ({ data: [], error: null }),
        from: query,
        functions: { invoke: async () => ({ data: null, error: { message: "not in this check" } }) },
      };
    },
  };
}

// Boots once to store the device's state, then reopens (the member's real "open the app"), watching from the start.
async function openWatching({ fake, connected }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const page = await context.newPage();
  const errors = await consoleErrorCollector(page);
  await installMockCloud(page);
  if (fake) await page.addInitScript(fakeSupabase, fake);
  await page.goto(target.url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#app", { state: "visible", timeout: 15000 });
  await page.evaluate(async (conn) => {
    await window.dbSetSetting("haimunia:userName", "בדיקה");
    await window.dbSetSetting("haimunia:connectChoice", conn ? "connected" : "offline");
    try {
      localStorage.setItem("haimunia:firstImportAnswered", "1");
      // supabase-js keeps a signed-in session under this key (connect.js AUTH_STORAGE_KEY).
      if (conn) localStorage.setItem("haimunia:auth", JSON.stringify({ access_token: "x" })); else localStorage.removeItem("haimunia:auth");
    } catch (e) {}
  }, connected);
  // Watch every 40 ms from the very first script on the reopened page.
  await page.addInitScript(() => {
    window.__joinSeen = [];
    const t0 = performance.now();
    const tick = () => {
      const f = document.querySelector("[data-join-inline]");
      if (f && f.getClientRects().length) window.__joinSeen.push(Math.round(performance.now() - t0) + ":" + f.getAttribute("data-join-inline"));
      if (performance.now() - t0 < 6000) setTimeout(tick, 40);
    };
    setTimeout(tick, 0);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#app", { state: "visible", timeout: 15000 });
  return { context, page, errors };
}
const closeSheets = (page) => page.evaluate(() => { if (window.haimuniaConnect) window.haimuniaConnect.close(); document.querySelectorAll(".modal-overlay.open").forEach((o) => o.classList.remove("open")); });

// 1. A member, the club 3 s slow: רישום from the first paint, then the club tab while it is still loading.
{
  const { context, page, errors } = await openWatching({ fake: { inClub: true, delayMs: 3000 }, connected: true });
  await closeSheets(page);
  await page.waitForTimeout(700);
  const club = page.locator("[data-action='switch-tab'][data-tab='club']:visible");
  if (await club.count()) await club.first().click();
  await page.waitForTimeout(400);
  const loadingShown = await page.evaluate(() => !!document.querySelector("#content [data-club='loading']"));
  await page.waitForFunction(() => window.haimuniaClub && window.haimuniaClub.available(), null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(5000 - 1100);
  const seen = await page.evaluate(() => window.__joinSeen);
  check("a member, club 3 s slow: the join card never appears on רישום or on the club tab (sampled every 40 ms)", seen.length === 0, seen.slice(0, 6).join(" "));
  check("while it loads, the club tab says it is loading, without the join card", loadingShown);
  const ready = await page.evaluate(() => window.haimuniaClub.available());
  check("then the club is there", ready);
  check("no console errors, nothing left the origin", errors.length === 0 && page.__foreignRequests.length === 0, errors.concat(page.__foreignRequests).join(" | "));
  await context.close();
}
// 2. Signed in, not in a club: the card is there once the account is known.
{
  const { context, page } = await openWatching({ fake: { inClub: false, delayMs: 300 }, connected: true });
  await closeSheets(page);
  await page.click("#tabAddBtn").catch(() => {});
  const shown = await page.waitForSelector("#content [data-join-inline='add']", { timeout: 8000 }).then(() => true, () => false);
  check("signed in, not in a club: the join card is on רישום", shown);
  await context.close();
}
// 3. A guest who never connected: the card is on רישום.
{
  const { context, page } = await openWatching({ fake: null, connected: false });
  await closeSheets(page);
  await page.click("#tabAddBtn").catch(() => {});
  const shown = await page.waitForSelector("#content [data-join-inline='add']", { timeout: 8000 }).then(() => true, () => false);
  check("a guest: the join card is on רישום", shown);
  await context.close();
}

await browser.close();
await target.close();
if (failed) { console.log("\nFAILED"); process.exit(1); }
console.log("\nAll join card checks passed.");
