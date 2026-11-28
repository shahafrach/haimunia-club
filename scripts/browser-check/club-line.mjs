#!/usr/bin/env node
// Q-68: a member's own post in the club feed - its "⋯" menu (הוספת משפט / עריכת המשפט / הסרת המשפט) and the
// "משהו להוסיף?" sheet - on a 375px phone at normal and at 200% text (CSS zoom 2). No sideways scroll, nothing
// cut, every control at least 44px, and the line shows as plain text under the result. Local only: the Supabase
// client is a fake set before the app loads and lib/mockCloud.mjs aborts anything that leaves the origin.
import { chromium } from "playwright";
import { resolveLocalOnlyTarget } from "./lib/target.mjs";
import { consoleErrorCollector, dismissWelcomeModal } from "./lib/actions.mjs";
import { installMockCloud } from "./lib/mockCloud.mjs";

let failed = false;
function check(label, ok, detail = "") { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failed = true; }
const SHOTS = process.env.SHOTS || "";
const target = await resolveLocalOnlyTarget();
console.log(`Target: ${target.url} (local static server)`);
const browser = await chromium.launch();

function fakeSupabase({ role }) {
  const member = [{ club_id: "c1", role, share_defaults: {}, clubs: { name: "האימוניה" } }];
  const ann = [
    { id: "a1", body: "אימון חג בשישי ב-8:00", pinned: true, created_at: new Date().toISOString() },
    { id: "a2", body: "הודעה ישנה", pinned: false, created_at: new Date(Date.now() - 86400000).toISOString() },
  ];
  window.supabase = {
    createClient: () => {
      const result = (table) => {
        if (table === "circle_members") return { data: member, error: null };
        if (table === "club_announcements") return { data: ann, error: null };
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
        rpc: async (n) => {
          if (n === "circle_feed") return { data: [
            { post_id: "p1", author_id: "u1", author_name: "בדיקה", author_emoji: "💪", post_type: "POST_WORKOUT", published_at: new Date().toISOString(), title: "Back Squat", result_text: "5×5", body: "סוף סוף שברתי שיא 💪", reaction_counts: {}, my_reactions: [] },
            { post_id: "p2", author_id: "u2", author_name: "דנה", author_emoji: "🔥", post_type: "POST_WORKOUT", published_at: new Date().toISOString(), title: "Fran", result_text: "4:12", body: null, reaction_counts: {}, my_reactions: [] }], error: null };
          return { data: [], error: null };
        },
        from: query,
        functions: { invoke: async () => ({ data: null, error: { message: "not in this check" } }) },
      };
    },
  };
}

async function newPage(scale, fake) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, locale: "he-IL" });
  const page = await context.newPage();
  const errors = await consoleErrorCollector(page);
  await installMockCloud(page);
  if (fake) await page.addInitScript(fakeSupabase, fake);
  if (scale !== 1) await page.addInitScript((z) => { document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.zoom = String(z); }); }, scale);
  return { context, page, errors };
}
const measure = (page, scope) => page.evaluate((s) => {
  const de = document.documentElement, root = document.querySelector(s);
  const vis = (e) => e.offsetParent && e.getClientRects().length;
  const ctrls = [...root.querySelectorAll("button, summary, input:not([type=checkbox]), textarea")].filter(vis);
  return {
    page: de.scrollWidth <= de.clientWidth + 1,
    small: ctrls.filter((b) => b.getBoundingClientRect().height < 44).map((b) => (b.textContent || b.name || b.id).trim().slice(0, 24)),
    cut: ctrls.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => (b.textContent || b.id).trim().slice(0, 24)),
  };
}, scope);
const ok = (f) => f.page && !f.small.length && !f.cut.length;

for (const scale of [1, 2]) {
  const tag = scale === 1 ? "100%" : "200%";
  const { context, page, errors } = await newPage(scale, { role: "member" });
  await page.goto(target.url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#app", { state: "visible", timeout: 15000 });
  await page.evaluate(async () => {
    await window.dbSetSetting("haimunia:userName", "בדיקה");
    await window.dbSetSetting("haimunia:connectChoice", "connected");
    try { localStorage.setItem("haimunia:firstImportAnswered", "1"); } catch (e) {}
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-action='switch-tab'][data-tab='club']:visible", { timeout: 15000 });
  await page.evaluate(() => document.querySelectorAll(".modal-overlay.open").forEach((o) => o.classList.remove("open")));
  await page.click("[data-action='switch-tab'][data-tab='club']:visible");
  await page.waitForSelector("#content article", { timeout: 10000 });
  const card = await page.evaluate(() => {
    const a = [...document.querySelectorAll("#content article")];
    const mine = a.find((x) => /סוף סוף שברתי שיא/.test(x.textContent));
    return { line: !!mine, plain: mine ? !mine.querySelector("a,b,img") : false, menuMine: !!(mine && mine.querySelector(".more-menu")), menuOther: a.filter((x) => x !== mine).some((x) => x.querySelector("[data-club='edit-line']")) };
  });
  check(`[${tag}] the line shows under the result as plain text; only the own post has the menu`, card.line && card.plain && card.menuMine && !card.menuOther, JSON.stringify(card));
  await page.click("#content article .more-menu > summary");
  let f = await measure(page, "#content");
  check(`[${tag}] the open menu fits, controls >= 44px, nothing cut`, ok(f), JSON.stringify(f));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/q68-menu-${tag}.png` });
  await page.click("#content [data-club='edit-line']");
  await page.waitForSelector("#clubLineOverlay.open");
  await page.waitForTimeout(300);
  f = await measure(page, "#clubLineOverlay");
  const sheet = await page.evaluate(() => ({ value: document.getElementById("clubLineInput").value, submit: document.getElementById("clubLineSubmit").textContent }));
  check(`[${tag}] the sheet opens prefilled to edit; fits, controls >= 44px, nothing cut`, ok(f) && sheet.value === "סוף סוף שברתי שיא 💪" && sheet.submit === "שמירה", JSON.stringify({ f, sheet }));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/q68-sheet-${tag}.png` });
  check(`[${tag}] no console errors, nothing left the origin`, errors.length === 0 && page.__foreignRequests.length === 0, errors.concat(page.__foreignRequests).join(" | "));
  await context.close();
}
await browser.close();
await target.close();
if (failed) { console.log("\nFAILED"); process.exit(1); }
console.log("\nAll club line checks passed.");
