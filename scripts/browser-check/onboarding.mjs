#!/usr/bin/env node
// Q-70: the new first run, screen by screen, on a 375px phone at normal and at 200% text (CSS zoom 2).
//   1. the link page in Safari (#j=CODE): the gym, the install steps, the code, and the cookie it leaves
//   2. the installed app's first launch with that cookie: straight to 'איך קוראים לך?' (the one typed field)
//   3. 'הצטרפות' -> 'אישור עם Face ID' (navigator.credentials.create mocked; called inside the tap)
//   4. 'יש לך אימונים קודמים?' -> 'אין לי' -> רישום with בחירת תרגיל, and the recovery nudge
// plus the fallbacks: no cookie (three choices, then the name and a code field), and no passkey on the device
// (the recovery card at once). Every screen: no sideways scroll, nothing cut, every control at least 44px.
// Local only: the Supabase client and Turnstile are fakes set before the app loads, and lib/mockCloud.mjs
// aborts anything that leaves the origin. SHOTS=<dir> saves a screenshot of each screen.
import { chromium } from "playwright";
import { resolveLocalOnlyTarget } from "./lib/target.mjs";
import { consoleErrorCollector } from "./lib/actions.mjs";
import { installMockCloud } from "./lib/mockCloud.mjs";

let failed = false;
function check(label, ok, detail = "") { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failed = true; }
const SHOTS = process.env.SHOTS || "";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const target = await resolveLocalOnlyTarget();
console.log(`Target: ${target.url} (local static server)`);
const browser = await chromium.launch();

// The backend as the first run sees it. log is read back by the checks.
function fakeBackend(opts) {
  window.__be = { log: { anon: 0, updates: 0, rpc: [], regStart: 0, regVerify: 0, creates: 0, user: null } };
  const L = window.__be.log;
  let user = null, member = false, profile = null;
  window.turnstile = { render: (_h, o) => { window.__ts = o; }, execute: () => { window.__ts.callback("ts-token"); } };
  window.supabase = {
    createClient: () => {
      const query = (table) => {
        const q = {};
        for (const m of ["select", "eq", "order", "limit", "lt", "in", "is", "neq", "gte", "lte", "range", "upsert", "insert", "delete"]) q[m] = () => q;
        q.update = (row) => { if (table === "profiles") profile = { ...(profile || {}), ...row }; return q; };
        q.maybeSingle = async () => ({ data: profile, error: null });
        q.single = q.maybeSingle;
        q.then = (ok, no) => Promise.resolve(table === "circle_members" ? { data: member ? [{ club_id: "c1", role: "member", share_defaults: {}, clubs: { name: "האימוניה" } }] : [], error: null } : { data: [], error: null }).then(ok, no);
        return q;
      };
      return {
        auth: {
          getSession: async () => ({ data: { session: user ? { user } : null } }),
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
          signInAnonymously: async () => { L.anon++; user = { id: "u1", is_anonymous: true }; return { data: { user }, error: null }; },
          updateUser: async (a) => { L.updates++; L.user = a.email.split("@")[0]; user = { id: "u1", is_anonymous: false, email: a.email }; return { data: { user }, error: null }; },
          refreshSession: async () => ({ data: { session: { user } } }),
          _startPasskeyRegistration: async () => { L.regStart++; return { data: { challenge_id: "rc1", options: { challenge: "AAAA", rp: { id: "haimunia.pages.dev", name: "האימוניה" }, user: { id: "dTE", name: user.email, displayName: "" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }] } }, error: null }; },
          _verifyPasskeyRegistration: async () => { L.regVerify++; return { data: { id: "pk1" }, error: null }; },
          _startPasskeyAuthentication: async () => ({ data: { challenge_id: "ac1", options: { challenge: "AAAA", rpId: "haimunia.pages.dev", allowCredentials: [] } }, error: null }),
          signOut: async () => ({}),
        },
        rpc: async (n, a) => { L.rpc.push([n, a]); if (n === "join_circle") { member = true; return { data: { status: "joined" }, error: null }; } return { data: [], error: null }; },
        from: query,
        functions: { invoke: async (n) => n === "issue-recovery-code" ? { data: { recovery_code: "ABCD-EFGH-JKLM-NPQR" }, error: null } : { data: null, error: { message: "not in this check" } } },
      };
    },
  };
  if (opts.installed) {
    Object.defineProperty(navigator, "standalone", { get: () => true });
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q));
  }
  if (opts.passkey) {
    // The platform authenticator, mocked: create() resolves at once with a credential.
    Object.defineProperty(navigator, "credentials", { configurable: true, value: { get: () => Promise.reject(new Error("NotAllowedError")), store: async () => {},
      create: () => { L.creates++; L.createdInTap = !!window.__inTap; return Promise.resolve({ id: "c1", type: "public-key", response: { attestationObject: new Uint8Array([1]).buffer, clientDataJSON: new Uint8Array([2]).buffer }, getClientExtensionResults: () => ({}) }); } } });
    document.addEventListener("click", () => { window.__inTap = true; setTimeout(() => { window.__inTap = false; }, 0); }, true);
  } else {
    // A device with no passkeys at all.
    try { delete window.PublicKeyCredential; } catch (e) {}
    Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: undefined });
  }
}

async function newPage(scale, opts) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, locale: "he-IL", userAgent: IPHONE });
  if (opts.cookie) await context.addCookies([{ name: "hm_join", value: opts.cookie, url: target.url, secure: false, sameSite: "Lax" }]);
  const page = await context.newPage();
  const errors = await consoleErrorCollector(page);
  await installMockCloud(page);
  // The one report the first launch sends (connect.js probeHandoff), answered here and read back.
  page.__probes = [];
  await page.route(/\/rest\/v1\/rpc\/client_error_report$/, (route) => {
    if (route.request().method() === "POST") page.__probes.push(route.request().postDataJSON());
    return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: "" });
  });
  await page.addInitScript(fakeBackend, opts);
  if (scale !== 1) await page.addInitScript((z) => { document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.zoom = String(z); }); }, scale);
  return { context, page, errors };
}
const measure = (page) => page.evaluate(() => {
  const de = document.documentElement, root = document.querySelector("#connectOverlay.open") || document.querySelector("#app");
  const vis = (e) => e.offsetParent && e.getClientRects().length;
  const ctrls = [...root.querySelectorAll("button, summary, input:not([type=checkbox]), a.save-btn")].filter(vis);
  return {
    page: de.scrollWidth <= de.clientWidth + 1,
    small: ctrls.filter((b) => b.getBoundingClientRect().height < 44).map((b) => (b.textContent || b.name || b.id).trim().slice(0, 24)),
    cut: ctrls.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => (b.textContent || b.id).trim().slice(0, 24)),
    typed: [...root.querySelectorAll("#connectBody input:not([type=checkbox])")].filter(vis).length,
  };
});
const fits = (f) => f.page && !f.small.length && !f.cut.length;
const detail = (f) => JSON.stringify({ page: f.page, small: f.small, cut: f.cut });
const view = (page) => page.evaluate(() => {
  const b = document.querySelector("#connectBody");
  if (!document.querySelector("#connectOverlay.open")) return "closed";
  if (b.querySelector("[data-connect='go-join-name']")) return "start";
  if (b.querySelector("[data-connect-form='join-name']")) return "join-name";
  if (b.querySelector("[data-connect='passkey-create']")) return "secure";
  if (b.querySelector("#connectRecoveryCard")) return "card";
  if (b.querySelector("[data-connect='restore-skip']")) return "restore-offer";
  if (b.querySelector("#connectJoinCode")) return "install";
  return "other";
});
const waitView = (page, v) => page.waitForFunction((want) => {
  const b = document.querySelector("#connectBody");
  const open = !!document.querySelector("#connectOverlay.open");
  const sel = { start: "[data-connect='go-join-name']", "join-name": "[data-connect-form='join-name']", secure: "[data-connect='passkey-create']", card: "#connectRecoveryCard", "restore-offer": "[data-connect='restore-skip']", install: "#connectJoinCode" }[want];
  return want === "closed" ? !open : open && b && b.querySelector(sel);
}, v, { timeout: 8000 });
const tap = async (page, sel) => { await page.locator(sel).first().tap(); await page.waitForTimeout(350); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/q70-${name}.png` }); };

for (const scale of [1, 2]) {
  const tag = scale === 1 ? "100%" : "200%";

  // 1. The link page in Safari.
  {
    const { context, page, errors } = await newPage(scale, { installed: false, passkey: true });
    await page.goto(target.url + "#j=abcd2345", { waitUntil: "domcontentloaded" });
    await waitView(page, "install");
    const f = await measure(page);
    check(`[${tag}] 1 link page: the gym, the steps and the code fit`, fits(f), detail(f));
    const t = await page.evaluate(() => ({ lead: document.querySelector("#connectInviteLead").textContent, code: document.querySelector("#connectJoinCode").textContent, later: !!document.querySelector("[data-connect='install-later']"), cookie: document.cookie }));
    check(`[${tag}] 1 link page: gym name, code ABCD 2345, a way to just log, and the cookie for the installed app`,
      /האימוניה/.test(t.lead) && t.code === "ABCD 2345" && t.later && /hm_join=ABCD2345/.test(t.cookie), JSON.stringify(t));
    await shot(page, `1-link-${tag}`);
    check(`[${tag}] 1 no console errors, nothing left the origin`, errors.length === 0 && page.__foreignRequests.length === 0, errors.concat(page.__foreignRequests).join(" | "));
    await context.close();
  }

  // 2-4. The installed app's first launch with the cookie, Face ID on the device.
  {
    const { context, page, errors } = await newPage(scale, { installed: true, passkey: true, cookie: "ABCD2345" });
    await page.goto(target.url, { waitUntil: "domcontentloaded" });
    await waitView(page, "join-name");
    let f = await measure(page);
    check(`[${tag}] 2 first launch with the cookie: straight to the name, one typed field, it fits`, fits(f) && f.typed === 1, detail(f) + " typed=" + f.typed);
    await shot(page, `2-name-${tag}`);
    await page.locator("#connect-displayName").fill("דנה");
    await tap(page, "#connectBody button[type=submit]");
    await waitView(page, "secure");
    f = await measure(page);
    const label = await page.locator("[data-connect='passkey-create']").textContent();
    check(`[${tag}] 3 'אישור עם Face ID' once the challenge is ready; it fits`, fits(f) && /אישור עם Face ID/.test(label), detail(f) + " " + label);
    await shot(page, `3-faceid-${tag}`);
    await tap(page, "[data-connect='passkey-create']");
    await waitView(page, "restore-offer");
    const log = await page.evaluate(() => window.__be.log);
    check(`[${tag}] 3 one account, the cookie's code, Face ID created inside the tap and verified`,
      log.anon === 1 && log.updates === 1 && log.regStart === 1 && /^haimunia_[a-z2-9]{6}$/.test(log.user) && JSON.stringify(log.rpc.filter((r) => r[0] === "join_circle")) === JSON.stringify([["join_circle", { p_token: "ABCD2345" }]]) && log.creates === 1 && log.createdInTap && log.regVerify === 1, JSON.stringify(log));
    f = await measure(page);
    check(`[${tag}] 4 'יש לך אימונים קודמים?' fits`, fits(f), detail(f));
    await shot(page, `4-previous-${tag}`);
    await tap(page, "[data-connect='restore-skip']");
    await waitView(page, "closed");
    const end = await page.evaluate(() => ({ pick: !!document.querySelector("[data-action='open-movement-picker'], [data-action='open-picker']") || /בחירת תרגיל/.test(document.querySelector("#app").textContent), nudge: !!document.querySelector("#recoveryNudge"), tab: document.querySelector('#bottomTabBar [data-tab="add"]')?.getAttribute("aria-current") || document.querySelector('#bottomTabBar [data-tab="add"]')?.className, cookie: document.cookie }));
    f = await measure(page);
    check(`[${tag}] 5 רישום with בחירת תרגיל and the recovery nudge; the cookie is gone`, end.pick && end.nudge && !/hm_join=/.test(end.cookie) && fits(f), JSON.stringify(end) + " " + detail(f));
    await shot(page, `5-log-${tag}`);
    const hp = page.__probes.filter((p) => p.p_name === "HandoffProbe");
    check(`[${tag}] first launch: one HandoffProbe, the code arrived (c1 ios17.05)`, hp.length === 1 && /^c1 ios17\.05 ios$/.test(hp[0].p_message), JSON.stringify(hp));
    check(`[${tag}] 2-5 no console errors, nothing left the origin`, errors.length === 0 && page.__foreignRequests.length === 0, errors.concat(page.__foreignRequests).join(" | "));
    await context.close();
  }

  // Fallbacks: no cookie (three choices, then the code field) and no passkey on the device (the card at once).
  {
    const { context, page, errors } = await newPage(scale, { installed: true, passkey: false });
    await page.goto(target.url, { waitUntil: "domcontentloaded" });
    await waitView(page, "start");
    let f = await measure(page);
    const n = await page.evaluate(() => document.querySelectorAll("#connectBody button.save-btn").length);
    check(`[${tag}] no cookie: three choices, one filled, nothing typed; it fits`, fits(f) && n === 1 && f.typed === 0, detail(f) + " filled=" + n);
    await shot(page, `2b-start-${tag}`);
    await tap(page, "[data-connect='go-join-name']");
    await waitView(page, "join-name");
    f = await measure(page);
    check(`[${tag}] no cookie: the name, a paste button and the code field; it fits`, fits(f) && f.typed === 2 && await page.locator("#connectPasteCode").count() === 1, detail(f));
    await shot(page, `2c-name-code-${tag}`);
    await page.locator("#connect-displayName").fill("דנה");
    await page.locator("#connect-code").fill("abcd 2345");
    await tap(page, "#connectBody button[type=submit]");
    await waitView(page, "card");
    f = await measure(page);
    const card = await page.evaluate(() => ({ user: document.querySelector("#connectCardUser")?.textContent, code: document.querySelector("#connectRecoveryCode")?.textContent }));
    check(`[${tag}] no passkey: the recovery card at once (username + code); it fits`, fits(f) && /^haimunia_/.test(card.user || "") && card.code === "ABCD-EFGH-JKLM-NPQR", detail(f) + " " + JSON.stringify(card));
    await shot(page, `3b-card-${tag}`);
    await tap(page, "[data-connect='card-done']");
    await waitView(page, "restore-offer");
    check(`[${tag}] no passkey: on to screen 4`, (await view(page)) === "restore-offer");
    const hp = page.__probes.filter((p) => p.p_name === "HandoffProbe");
    check(`[${tag}] first launch without the cookie: one HandoffProbe, c0`, hp.length === 1 && /^c0 /.test(hp[0].p_message), JSON.stringify(hp));
    check(`[${tag}] fallbacks: no console errors, nothing left the origin`, errors.length === 0 && page.__foreignRequests.length === 0, errors.concat(page.__foreignRequests).join(" | "));
    await context.close();
  }
}

await browser.close();
await target.close();
if (failed) { console.log("\nFAILED"); process.exit(1); }
console.log("\nAll onboarding checks passed.");
