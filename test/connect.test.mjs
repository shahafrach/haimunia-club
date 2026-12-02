// CONNECTED MODE, PHASE 1: the first-run choice, sign-up / sign-in with a username, and joining
// the club by the one fixed link. The Supabase library and Turnstile are replaced by fakes; no
// request leaves the test, and the private log is never part of any call.
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootApp } from "./helpers/boot.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TOKEN = "ab".repeat(32);
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label) { for (let i = 0; i < 300; i++) { if (fn()) return; await wait(10); } assert.fail("timed out: " + label); }

function fakeBackend(opts = {}) {
  const log = { signIn: 0, update: null, rpc: [], invoke: [], from: [], captchaTokens: [] };
  const state = { user: null, member: false, profile: null, joinStatus: "joined", ...opts };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: state.user ? { user: state.user } : null } }),
      signInAnonymously: async (o) => { log.signIn++; log.captchaTokens.push(o && o.options && o.options.captchaToken); state.user = { id: "u1", is_anonymous: true }; return { data: { user: state.user }, error: null }; },
      updateUser: async (a, o) => { log.updates = (log.updates || 0) + 1; log.update = { a, o }; state.user = { id: "u1", is_anonymous: false, email: a.email }; return { data: { user: state.user }, error: null }; },
      refreshSession: async () => ({ data: { session: { user: state.user } } }),
      signInWithPassword: async (a) => { log.login = a; state.user = { id: "u1", is_anonymous: false, email: a.email }; return { data: {}, error: null }; },
      // Q-38c: Supabase's native passkeys. passkeyUser: who the authenticator signs in as (null: none saved here).
      signInWithPasskey: async () => {
        log.passkeySignIn = (log.passkeySignIn || 0) + 1;
        if (!state.passkeyUser) return { data: null, error: { code: "webauthn_credential_not_found", message: "not found" } };
        state.user = state.passkeyUser; return { data: { user: state.user, session: { user: state.user } }, error: null };
      },
      // Q-70: the split registration (opts.split), as the vendored client has it.
      ...(state.split ? {
        _startPasskeyRegistration: async () => { log.regStart = (log.regStart || 0) + 1; return { data: { challenge_id: "rc1", options: { challenge: "AAAA", rp: { id: "haimunia.pages.dev", name: "האימוניה" }, user: { id: "dTE", name: state.user && state.user.email, displayName: "" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }] } }, error: null }; },
        _verifyPasskeyRegistration: async (a) => { log.regVerify = a; return state.regFail ? { data: null, error: { message: "bad" } } : { data: { id: "pk1" }, error: null }; },
      } : {}),
      registerPasskey: async () => { log.passkeyRegister = (log.passkeyRegister || 0) + 1; return state.passkeyCancel ? { data: null, error: { name: "NotAllowedError", message: "cancelled" } } : { data: { id: "pk1" }, error: null }; },
      signOut: async () => { state.user = null; },
    },
    functions: {
      invoke: async (n, o) => {
        log.invoke.push(n);
        const b = (o && o.body) || {};
        log.bodies = log.bodies || []; log.bodies.push([n, b]);
        const no = { data: null, error: { name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code" } };
        if (n === "recover-password" && "reset_code" in b) return b.reset_code === "ABCD2345" ? { data: { ok: true, username: "dana_k" }, error: null } : no;
        if (n === "recover-password") return b.recovery_code === "7K2M-QX9D-4HNC-WB8F" ? { data: { ok: true, recovery_code: "NEWC-ODEN-EWCO-DE22" }, error: null } : no;
        if (n === "request-reset" && b.action === "request") return { data: { ok: true, request_token: "ef".repeat(32), request_ref: "A1B2C3", ready_at: "2026-11-18T20:00:00Z" }, error: null };
        if (n === "request-reset" && b.action === "complete") return state.resetReady ? { data: { ok: true, recovery_code: "NEWC-ODEN-EWCO-DE22" }, error: null } : no;
        return { data: { recovery_code: "ABCD-EFGH-JKLM-NPQR" }, error: null };
      },
    },
    rpc: async (n, a) => {
      log.rpc.push([n, a]);
      if (n === "join_circle") { if (state.joinStatus === "joined") state.member = true; return { data: { status: state.joinStatus }, error: null }; }
      return { data: null, error: { message: "unexpected " + n } };
    },
    from: (t) => {
      log.from.push(t);
      const q = {
        select: () => q, eq: () => q,
        maybeSingle: async () => ({ data: state.profile, error: null }),
        then: (res) => res({ data: state.member ? [{ club_id: "c1", role: "member" }] : [], error: null }),
        update: (row) => { state.profile = { ...(state.profile || {}), ...row }; return { eq: async () => ({ error: null }) }; },
      };
      return q;
    },
  };
  return { client, log, state };
}

async function boot(opts = {}) {
  const be = fakeBackend(opts.backend);
  const window = await bootApp({
    url: opts.url,
    seed: opts.seed,
    matchMedia: opts.standalone ? (q) => /display-mode: standalone/.test(q) : undefined,
    beforeScripts: (w) => {
      if (opts.ios) Object.defineProperty(w.navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1", configurable: true });
      if (opts.ua) Object.defineProperty(w.navigator, "userAgent", { value: opts.ua, configurable: true });
      w.supabase = { createClient: () => be.client };
      w.turnstile = { render: (_h, o) => { w.__ts = o; }, execute: () => { w.__ts.callback("ts-token"); } };
      w.scrollTo = () => {};
      if (opts.cookie) w.document.cookie = opts.cookie;
      if (opts.passkey) {
        w.PublicKeyCredential = function PublicKeyCredential() {};
        if (!w.navigator.credentials) Object.defineProperty(w.navigator, "credentials", { value: {}, configurable: true });
      }
    },
  });
  return { window, ...be };
}
const $ = (w, s) => w.document.querySelector(s);
function setVal(w, name, v) { w.document.querySelector(`#connectBody [name='${name}']`).value = v; }
function submit(w) { const f = $(w, "#connectBody form"); f.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true })); }
const open = (w) => $(w, "#connectOverlay").classList.contains("open");

// Q-70: a fresh device opens on the three choices; there is no welcome sheet before them.
async function firstRunStart(window) {
  await until(() => open(window) && $(window, "[data-connect='go-join-name']"), "the three choices");
  assert.equal($(window, "#welcomeOverlay").classList.contains("open"), false, "no welcome sheet");
}
// The join screen: the name (and the code when none came with the link or the cookie), then 'הצטרפות'.
async function joinWithName(window, name, code) {
  if (!$(window, "#connectBody [name='displayName']")) $(window, "[data-connect='go-join-name']").click();
  setVal(window, "displayName", name);
  if (code != null) setVal(window, "code", code);
  submit(window);
}
const GEN_EMAIL = /^haimunia_[a-hj-km-np-z2-9]{6}@members\.haimuniya\.invalid$/;

test("the link token is read from the fragment only, in all three shapes", async () => {
  const { window } = await boot();
  const p = window.haimuniaConnect.parseToken;
  assert.equal(p(`https://haimunia.pages.dev/#join=${TOKEN}`), TOKEN);
  assert.equal(p(`#invite=${TOKEN.toUpperCase()}`), TOKEN);
  assert.equal(p(TOKEN), TOKEN);
  assert.equal(p(`https://x.test/?join=${TOKEN}`), null, "a query string is not read");
  assert.equal(p("#join=short"), null);
});

test("first run: three choices; going on without the club stores it, offers the old log on an empty phone, sends nothing", async () => {
  const { window, log } = await boot();
  await firstRunStart(window);
  assert.match($(window, "#connectBody").textContent, /המשך בלי מועדון/);
  // Q-54: the close button is always there now (no sheet without a way out); closing leaves the choice for later.
  assert.equal($(window, "#connectCloseBtn").style.display, "", "the sheet can always be closed");
  $(window, "[data-connect='offline']").click();
  await until(() => $(window, "[data-connect='restore-skip']"), "screen 4");
  assert.match($(window, "#connectBody").textContent, /יש לך אימונים קודמים\?/);
  $(window, "[data-connect='restore-skip']").click();
  assert.equal(open(window), false);
  assert.equal(await window.dbGetSetting("haimunia:connectChoice"), "offline");
  assert.equal(log.signIn, 0);
  assert.deepEqual(log.rpc, []);
});

test("Q-70: joining is one typed field: a generated username, a random password nobody sees, the club, the name, the card", async () => {
  const { window, log, state } = await boot();
  await firstRunStart(window);
  await joinWithName(window, "  דנה   כהן ", "abcd 2345");
  await until(() => $(window, "#connectRecoveryCard"), "the card (no Face ID on this device)");
  assert.deepEqual(log.captchaTokens, ["ts-token"]);
  assert.equal(log.updates, 1);
  assert.match(log.update.a.email, GEN_EMAIL);
  assert.equal(log.update.a.password.length, 28);
  assert.doesNotMatch(window.document.body.innerHTML, new RegExp(log.update.a.password), "the password is never on screen");
  assert.deepEqual(log.rpc, [["join_circle", { p_token: "ABCD2345" }]]);
  assert.deepEqual([state.profile.display_name, state.profile.emoji], ["דנה כהן", "💪"]);
  assert.equal(await window.dbGetSetting("haimunia:userName"), "דנה כהן", "the same name is the app's");
  assert.deepEqual(log.invoke, ["issue-recovery-code"]);
  const user = log.update.a.email.split("@")[0];
  assert.equal($(window, "#connectCardUser").textContent, user, "the card: the username");
  assert.equal($(window, "#connectRecoveryCode").textContent, "ABCD-EFGH-JKLM-NPQR", "and the code");
  assert.equal(await window.dbGetSetting("haimunia:connectChoice"), "connected");
  assert.equal(await window.dbGetSetting("haimunia:onboardStep"), "secure", "until the card is passed, a relaunch comes back to it");
  $(window, "[data-connect='card-done']").click();
  await until(() => $(window, "[data-connect='restore-skip']"), "screen 4");
  $(window, "[data-connect='restore-skip']").click();
  assert.equal(open(window), false, "on to רישום");
  assert.equal(await window.dbGetSetting("haimunia:onboardStep"), null);
  // Not saved yet: the card comes back on רישום.
  window.render();
  assert.ok($(window, "#recoveryNudge"), "the nudge on רישום");
  $(window, "[data-action='recovery-nudge-later']").click();
  assert.equal($(window, "#recoveryNudge"), null, "'אחר כך' hides it for this session");
});

test("Q-70: no name, or a code that is not one: said in place, nothing sent", async () => {
  const { window, log } = await boot();
  await firstRunStart(window);
  await joinWithName(window, "ד", "");
  assert.match($(window, "#connectBody").textContent, /2 עד 40 תווים/);
  assert.match($(window, "#connect-code-err").textContent, /קוד המועדון/);
  setVal(window, "displayName", "דנה"); setVal(window, "code", "ABC"); submit(window);
  assert.match($(window, "#connect-code-err").textContent, /8 אותיות באנגלית וספרות/);
  assert.equal($(window, "#connect-code").getAttribute("aria-invalid"), "true");
  assert.equal(log.signIn, 0);
  assert.equal(log.updates || 0, 0);
});

test("a link opened in the address bar is kept in memory, removed from the address, and joins after sign-in", async () => {
  const { window, log } = await boot({ url: `https://haimunia.pages.dev/#join=${TOKEN}`, seed: undefined });
  await until(() => open(window), "choice for a link");
  assert.equal(window.location.hash, "", "the token is out of the address bar");
  $(window, "[data-connect='go-login']").click();
  setVal(window, "username", "dana_k");
  setVal(window, "password", "Abcdefghi1");
  submit(window);
  await until(() => log.rpc.length === 1, "join");
  assert.deepEqual(log.rpc[0], ["join_circle", { p_token: TOKEN }]);
  assert.equal(log.login.email, "dana_k@members.haimuniya.invalid");
});

test("a dead code: told in large text; the retry reuses the same account (never a second one)", async () => {
  const { window, log, state } = await boot({ backend: { joinStatus: "invalid" } });
  await firstRunStart(window);
  await joinWithName(window, "דנה", "ZZZZ2345");
  await until(() => $(window, "#connect-join-error"), "invalid text");
  assert.match($(window, "#connect-join-error").textContent, /לא תקפים.*8 התווים/);
  assert.ok($(window, "#connectBody input.join-field[name='code']"), "one large field to type it again");
  assert.equal(log.signIn, 1);
  state.joinStatus = "joined";
  setVal(window, "displayName", "דנה"); setVal(window, "code", "ABCD2345"); submit(window);
  await until(() => $(window, "#connectRecoveryCard"), "joined");
  assert.equal(log.signIn, 1, "one anonymous session");
  assert.equal(log.updates, 1, "one account");
  assert.deepEqual(log.rpc.map((r) => r[1].p_token), ["ZZZZ2345", "ABCD2345"]);
});

test("a device that chose to be connected restores its session on open; an offline device never loads the library", async () => {
  const { window, log } = await boot({ backend: { user: { id: "u1", is_anonymous: false }, member: true, profile: { display_name: "דנה", emoji: "💪" } } });
  await window.dbSetSetting("haimunia:connectChoice", "connected");
  await window.haimuniaConnect.init();
  assert.ok(log.from.includes("circle_members"));
  const row = $(window, "[data-action='open-connect']");
  assert.ok(row, "Settings has the club row");
});

// Q-38g: the recovery code is kept on purpose now, in the app's IndexedDB settings only (tested below), never in
// localStorage or sessionStorage.
test("no web storage for codes, and no private-log data is part of any call", async () => {
  const src = readFileSync(path.join(root, "src/connect.js"), "utf8");
  assert.doesNotMatch(src, /localStorage\.setItem|sessionStorage|private_records|bodyweight|entries/i);
  assert.match(src, /"haimunia:auth"/);
});

// ---- Q-37: the short join code ---------------------------------------------------------------------

// Q-70: the installed app's first run is the same three choices (the old log is screen 4, after them).
async function firstRunInstalled(window) { await firstRunStart(window); }

test("the short code: #j= links, typed in any case with spaces or dashes; anything else is refused", async () => {
  const { window } = await boot();
  const p = window.haimuniaConnect.parseToken;
  assert.equal(p("https://haimunia.pages.dev/#j=ABCD2345"), "ABCD2345");
  assert.equal(p("#j=abcd-2345"), "ABCD2345");
  assert.equal(p("abcd2345"), "ABCD2345");
  assert.equal(p(" ABCD 2345 "), "ABCD2345");
  assert.equal(p("ab cd-23 45"), "ABCD2345");
  assert.equal(p("ABCD–2345"), "ABCD2345", "an en dash, as a phone may type it");
  assert.equal(p(`#join=${TOKEN}`), TOKEN, "the long link still works");
  for (const bad of ["ABCD234", "ABCD23456", "ABCD2340", "ABCDO345", "ABCD1345", "ABCDI345", "ABCDL345", "#join=ABCD2345", "#j=" + TOKEN, "hello world", "https://haimunia.pages.dev/"]) {
    assert.equal(p(bad), null, bad);
  }
});

test("a short link opened in Safari: the code in large type, a copy button and the iPhone install steps; nothing is sent", async () => {
  const { window, log } = await boot({ url: "https://haimunia.pages.dev/#j=abcd2345", ios: true });
  await until(() => open(window) && $(window, "#connectJoinCode"), "install screen");
  assert.equal($(window, "#welcomeOverlay").classList.contains("open"), false, "the welcome sheet does not cover the code");
  assert.equal(window.location.hash, "", "the code is out of the address bar");
  assert.equal($(window, "#connectJoinCode").textContent, "ABCD 2345");
  assert.equal($(window, "#connectJoinCode").getAttribute("dir"), "ltr");
  const t = $(window, "#connectBody").textContent;
  assert.match(t, /כפתור השיתוף/);
  assert.match(t, /הוספה למסך הבית/);
  assert.match($(window, "#connectInstallAfter").textContent, /פותחים את האימוניה מהאייקון/);
  assert.match($(window, "#connectInviteLead").textContent, /הוזמנתם למועדון האימוניה/, "the gym's name");
  assert.match(window.document.cookie, /(^|; )hm_join=ABCD2345/, "Q-70: the code waits in a cookie for the installed app");
  assert.ok($(window, "[data-connect='install-later']"), "a member who does not install can still log");
  assert.equal(window.document.querySelectorAll("#connectInstallSteps li").length, 3);
  assert.equal($(window, "[data-connect='install-skip']"), null, "on an iPhone there is no 'continue in the browser': it would strand the account in Safari");
  let copied = ""; Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async (x) => { copied = x; } }, configurable: true });
  $(window, "[data-connect='copy-join-code']").click();
  await until(() => copied === "ABCD2345", "copied");
  assert.equal(log.signIn, 0);
  assert.deepEqual(log.rpc, []);
});

test("the same link in a browser that is not an iPhone: its own steps, and it may go on in the browser", async () => {
  const { window, log } = await boot({ url: "https://haimunia.pages.dev/#j=ABCD2345" });
  await until(() => $(window, "#connectJoinCode"), "install screen");
  assert.match($(window, "#connectBody").textContent, /שלוש הנקודות/);
  $(window, "[data-connect='install-skip']").click();
  await until(() => $(window, "#connectBody [name='displayName']"), "the name");
  assert.ok($(window, "#connectCodeReady"), "the code is kept");
  assert.deepEqual(log.rpc, []);
});

test("Q-70: installed app, first launch: the cookie's code is there, so the one field is the name", async () => {
  const { window, log, state } = await boot({ standalone: true, cookie: "hm_join=ABCD2345" });
  await until(() => open(window) && $(window, "#connectBody [name='displayName']"), "straight to the name");
  assert.ok($(window, "#connectCodeReady"), "no code field: it came with the install");
  assert.equal($(window, "#connectBody [name='code']"), null);
  assert.equal($(window, "#firstImportOverlay").classList.contains("open"), false, "no import sheet first");
  await joinWithName(window, "דנה");
  await until(() => $(window, "#connectRecoveryCard"), "joined");
  assert.deepEqual(log.rpc, [["join_circle", { p_token: "ABCD2345" }]], "the cookie's code, once");
  assert.doesNotMatch(window.document.cookie, /hm_join=/, "cleared once in the club");
  // The arrival check is fire-and-forget (connect.js probeHandoff), so it can land a moment after the join: wait for
  // it (at most 2 s), then the same assertion. Q-79's membership hint added one settings write to this flow.
  for (let i = 0; i < 40 && (await window.dbGetSetting("haimunia:handoffProbed")) !== true; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(await window.dbGetSetting("haimunia:handoffProbed"), true, "the arrival check ran once");
  assert.deepEqual([state.profile.display_name, state.profile.emoji], ["דנה", "💪"]);
  $(window, "[data-connect='card-done']").click();
  await until(() => $(window, "[data-connect='restore-skip']"), "screen 4");
  $(window, "[data-connect='restore-skip']").click();
  // The status screen can still change the name.
  window.haimuniaConnect.open("status");
  $(window, "[data-connect='go-profile']").click();
  await until(() => $(window, "#connectBody [name='displayName']"), "profile");
  assert.equal($(window, "#connectBody [name='displayName']").value, "דנה");
  setVal(window, "displayName", "דנה כהן"); setVal(window, "emoji", "🔥");
  submit(window);
  await until(() => /חברים במועדון/.test($(window, "#connectBody").textContent), "status again");
  assert.deepEqual([state.profile.display_name, state.profile.emoji], ["דנה כהן", "🔥"]);
});

test("Q-70: no cookie on the first launch: the code is one paste, read inside the tap; a transfer code is not taken", async () => {
  const { window, log } = await boot({ standalone: true });
  await firstRunStart(window);
  $(window, "[data-connect='go-join-name']").click();
  setVal(window, "displayName", "דנה");
  let reads = 0, clip = "TRANSFER";
  Object.defineProperty(window.navigator, "clipboard", { value: { readText: () => { reads++; return Promise.resolve(clip); } }, configurable: true });
  clip = window.haimuniaTransfer.encodeCode(new Uint8Array(13).fill(7));
  $(window, "[data-connect='paste-code']").click();
  assert.equal(reads, 1, "readText ran inside the tap");
  await until(() => /בלוח אין קוד מועדון/.test($(window, "#connectPasteNote").textContent), "not a club code");
  assert.equal($(window, "#connect-code").value, "");
  clip = "https://haimunia.pages.dev/#j=abcd2345";
  $(window, "[data-connect='paste-code']").click();
  await until(() => $(window, "#connect-code").value === "ABCD 2345", "pasted");
  assert.equal($(window, "#connect-displayName").value, "דנה", "the name typed stays");
  submit(window);
  await until(() => log.rpc.length === 1, "joined");
  assert.deepEqual(log.rpc[0], ["join_circle", { p_token: "ABCD2345" }]);
  assert.equal(await window.dbGetSetting("haimunia:handoffProbed"), true);
});

test("a wrong code from the server (installed app): large text, and one field to try again", async () => {
  const { window, log } = await boot({ standalone: true, backend: { joinStatus: "invalid" } });
  await firstRunStart(window);
  await joinWithName(window, "דנה", "ZZZZ2345");
  await until(() => $(window, "#connect-join-error"), "server error");
  assert.match($(window, "#connect-join-error").textContent, /לא תקפים.*8 התווים/);
  assert.ok($(window, "#connectBody input.join-field[name='code']"), "one large field to type it again");
  assert.equal(log.rpc.length, 1);
});

test("a member with no first-run name still gets the profile screen after joining", async () => {
  const { window, state } = await boot({ standalone: true, backend: { user: { id: "u1", is_anonymous: false } } });
  await window.dbSetSetting("haimunia:connectChoice", "connected");
  await window.haimuniaConnect.init();
  window.haimuniaConnect.open("join");
  setVal(window, "link", "https://haimunia.pages.dev/#j=ABCD2345"); submit(window);
  await until(() => $(window, "#connectBody [name='displayName']"), "profile");
  assert.equal(state.member, true);
});

test("a link opened before any choice goes straight to the name: the three choices are not asked again", async () => {
  const { window } = await boot({ url: `https://haimunia.pages.dev/#join=${TOKEN}` });
  await until(() => open(window) && $(window, "#connectBody [name='displayName']"), "the name");
  assert.ok($(window, "[data-connect='go-login']"), "an existing account can still sign in");
});

// ---- Q-38c / Q-38d / Q-38e: self-service sign-in and recovery, no person in it ------------------------------

const DANA = { id: "u1", is_anonymous: false, email: "dana_k@members.haimuniya.invalid" };
async function signedOutDevice(opts = {}) {
  const b = await boot({ passkey: true, ...opts, backend: { member: true, profile: { display_name: "דנה", emoji: "💪" }, ...(opts.backend || {}) } });
  await b.window.dbSetSetting("haimunia:connectChoice", "connected");
  await b.window.haimuniaConnect.init();
  b.window.haimuniaConnect.open();
  await until(() => $(b.window, "#connectSignedOut"), "signed-out notice");
  return b;
}

test("sign-in with Face ID: 1 tap from the signed-out notice, no username, no password", async () => {
  const { window, log } = await signedOutDevice({ backend: { passkeyUser: DANA } });
  assert.ok($(window, "[data-connect='passkey-signin']"), "Face ID is the first button");
  $(window, "[data-connect='passkey-signin']").click();
  await until(() => $(window, "#connectUsername"), "signed in");
  assert.equal(log.passkeySignIn, 1);
  assert.equal(log.login, undefined, "no password sign-in");
  assert.equal($(window, "#connectUsername").textContent, "dana_k", "the username is shown");
  assert.equal(await window.dbGetSetting("haimunia:connectChoice"), "connected");
});

test("Face ID with nothing saved on this phone: a plain answer, and the password is right there", async () => {
  const { window } = await signedOutDevice({ ios: true });
  $(window, "[data-connect='go-login']").click();
  assert.ok($(window, "#connectBody [data-connect='passkey-signin']"), "the login screen has Face ID first");
  $(window, "#connectBody [data-connect='passkey-signin']").click();
  await until(() => /אין Face ID שמור/.test($(window, "#connectBody").textContent), "not found");
  assert.ok($(window, "#connectBody [name='username']"), "the password form is still there");
});

test("without passkey support the screens simply have no Face ID button", async () => {
  const { window } = await boot({ backend: { member: true } });
  await window.dbSetSetting("haimunia:connectChoice", "connected");
  await window.haimuniaConnect.init();
  window.haimuniaConnect.open();
  await until(() => $(window, "#connectSignedOut"), "notice");
  assert.equal($(window, "[data-connect='passkey-signin']"), null);
});

test("Q-70: Face ID is the second tap: the challenge is fetched first, credentials.create runs inside the tap, then verify", async () => {
  const { window, log } = await boot({ passkey: true, ios: true, backend: { split: true } });
  let creates = 0, got = null;
  Object.defineProperty(window.navigator, "credentials", { value: { create: (o) => { creates++; got = o; return Promise.resolve({ id: "c1", type: "public-key", response: { attestationObject: new Uint8Array([1]).buffer, clientDataJSON: new Uint8Array([2]).buffer }, getClientExtensionResults: () => ({}) }); }, store: async () => {} }, configurable: true });
  await firstRunStart(window);
  await joinWithName(window, "דנה", "ABCD2345");
  await until(() => $(window, "[data-connect='passkey-create']"), "'אישור עם Face ID' once the challenge is ready");
  assert.equal(log.regStart, 1);
  assert.match($(window, "[data-connect='passkey-create']").textContent, /אישור עם Face ID/);
  $(window, "[data-connect='passkey-create']").click();
  assert.equal(creates, 1, "credentials.create ran synchronously inside the tap");
  assert.equal(got.publicKey.user.name, "דנה · האימוניה", "the phone's sheet shows the member's name, not the synthetic address");
  assert.equal(got.publicKey.user.displayName, "דנה · האימוניה");
  await until(() => log.regVerify, "verified");
  assert.equal(log.regVerify.challengeId, "rc1");
  assert.equal(log.regVerify.credential.id, "c1");
  await until(() => $(window, "[data-connect='restore-skip']"), "screen 4, no card in the way");
  assert.equal(await window.dbGetSetting("haimunia:onboardStep"), "migrate");
  assert.equal(log.passkeyRegister || 0, 0, "the one-call register (which awaited first) is not used");
});

test("Q-70: a cancelled Face ID leaves no half account: the card is shown at once, with a retry", async () => {
  const { window, log } = await boot({ passkey: true, ios: true, backend: { split: true } });
  Object.defineProperty(window.navigator, "credentials", { value: { create: () => Promise.reject(Object.assign(new Error("cancelled"), { name: "NotAllowedError" })), store: async () => {} }, configurable: true });
  await firstRunStart(window);
  await joinWithName(window, "דנה", "ABCD2345");
  await until(() => $(window, "[data-connect='passkey-create']"), "Face ID button");
  $(window, "[data-connect='passkey-create']").click();
  await until(() => $(window, "#connectRecoveryCard"), "the card");
  assert.match($(window, "#connect-join-error").textContent, /Face ID לא הופעל/);
  assert.ok($(window, "[data-connect='go-secure']"), "Face ID can be tried again");
  assert.equal(log.updates, 1, "the same account");
  // Closing the app here: the next launch comes back to Face ID or the card.
  assert.equal(await window.dbGetSetting("haimunia:onboardStep"), "secure");
});

test("Q-70: an interrupted first run comes back to securing the account on the next launch", async () => {
  const { window } = await boot({ backend: { user: { id: "u1", is_anonymous: false, email: "haimunia_abc234@members.haimuniya.invalid" }, member: true, profile: { display_name: "דנה", emoji: "💪" } } });
  window.haimuniaConnect.close();
  await window.dbSetSetting("haimunia:connectChoice", "connected");
  await window.dbSetSetting("haimunia:onboardStep", "secure");
  await window.dbSetSetting("haimunia:recoveryCode", "ABCD-EFGH-JKLM-NPQR");
  await window.haimuniaConnect.init();
  await until(() => open(window) && $(window, "#connectRecoveryCard"), "back to the card (no Face ID here)");
  assert.equal($(window, "#connectCardUser").textContent, "haimunia_abc234");
});

test("forgot: Face ID, or the recovery code; 3 taps; no coach and no self-service request anywhere", async () => {
  const { window, log } = await signedOutDevice();
  let taps = 0;
  $(window, "[data-connect='go-forgot']").click(); taps++;
  const t = $(window, "#connectBody").textContent;
  assert.ok($(window, "#connectBody [data-connect='passkey-signin']"), "Face ID on the forgot screen");
  assert.doesNotMatch(t, /מאמן קוד|קוד איפוס|אין קוד מהמאמן|בקשה/, "no coach code, no request");
  assert.deepEqual([...window.document.querySelectorAll("#connectBody form input")].map((i) => i.name), ["username", "recoveryCode", "password", "passwordConfirm"]);
  setVal(window, "username", "Dana_K"); setVal(window, "recoveryCode", "7K2M-QX9D-4HNC-WB8F");
  setVal(window, "password", "Abcdefghi1"); setVal(window, "passwordConfirm", "Abcdefghi1");
  submit(window); taps++;
  await until(() => /NEWC-ODEN-EWCO-DE22/.test($(window, "#connectBody").textContent), "new recovery code once");
  assert.deepEqual(log.bodies.filter(([n]) => n === "recover-password").pop()[1], { username: "dana_k", recovery_code: "7K2M-QX9D-4HNC-WB8F", new_password: "Abcdefghi1" });
  assert.equal(log.login.email, "dana_k@members.haimuniya.invalid", "signed in with the new password");
  assert.deepEqual(log.bodies.filter(([n]) => n === "request-reset"), [], "request-reset is never called");
  const cb = $(window, "#connectSaved"); cb.checked = true; cb.dispatchEvent(new window.Event("change", { bubbles: true }));
  $(window, "[data-connect='after-code']").click(); taps++;
  await until(() => $(window, "[data-connect='passkey-create']"), "and Face ID is offered again, the one that was lost");
  assert.equal(taps, 3, "forgot, save, continue");
});

test("a wrong recovery code is one plain, large message", async () => {
  const { window } = await signedOutDevice();
  $(window, "[data-connect='go-forgot']").click();
  setVal(window, "username", "dana_k"); setVal(window, "recoveryCode", "ZZZZ-ZZZZ-ZZZZ-ZZZZ");
  setVal(window, "password", "Abcdefghi1"); setVal(window, "passwordConfirm", "Abcdefghi1");
  submit(window);
  await until(() => $(window, "#connect-join-error"), "error");
  assert.match($(window, "#connect-join-error").textContent, /לא נכונים/);
});

test("the last resort: 'פתיחת חשבון חדש', explained in one sentence, opens the join screen for a new account", async () => {
  const { window, log } = await signedOutDevice();
  $(window, "[data-connect='go-forgot']").click();
  assert.match($(window, "#connectNewAccountNote").textContent, /האימונים בטלפון נשארים.*החשבון הישן נמחק לבד אחרי שנה/);
  $(window, "[data-connect='new-account']").click();
  await until(() => $(window, "#connectBody [name='displayName']") && $(window, "#connectBody input.join-field[name='code']"), "the name and the code");
  assert.equal(log.signIn, 0, "nothing sent before 'הצטרפות'");
  assert.deepEqual(log.rpc, []);
});

test("Q-70: back in with the card alone: username + code, a random new password, then Face ID, then the new card", async () => {
  const { window, log } = await signedOutDevice({ backend: { split: true } });
  Object.defineProperty(window.navigator, "credentials", { value: { create: () => Promise.resolve({ id: "c2", type: "public-key", response: { attestationObject: new Uint8Array([1]).buffer, clientDataJSON: new Uint8Array([2]).buffer }, getClientExtensionResults: () => ({}) }), store: async () => {} }, configurable: true });
  $(window, "[data-connect='go-login']").click();
  $(window, "[data-connect='go-recover-card']").click();
  assert.deepEqual([...window.document.querySelectorAll("#connectBody form input")].map((i) => i.name), ["username", "recoveryCode"], "no password to type");
  setVal(window, "username", "Dana_K"); setVal(window, "recoveryCode", "7K2M-QX9D-4HNC-WB8F");
  submit(window);
  await until(() => $(window, "[data-connect='passkey-create']"), "Face ID");
  const body = log.bodies.filter(([n]) => n === "recover-password").pop()[1];
  assert.deepEqual([body.username, body.recovery_code, body.new_password.length], ["dana_k", "7K2M-QX9D-4HNC-WB8F", 28]);
  assert.equal(log.login.password, body.new_password, "signed in with it");
  $(window, "[data-connect='passkey-create']").click();
  await until(() => $(window, "#connectRecoveryCard"), "the new card, since the old one stopped working");
  assert.equal($(window, "#connectRecoveryCode").textContent, "NEWC-ODEN-EWCO-DE22");
});

test("signed in: the status screen can turn on Face ID later", async () => {
  const { window, log } = await boot({ passkey: true, backend: { user: DANA, member: true, profile: { display_name: "דנה", emoji: "💪" } } });
  await window.dbSetSetting("haimunia:connectChoice", "connected");
  await window.haimuniaConnect.init();
  window.haimuniaConnect.open();
  await until(() => $(window, "[data-connect='passkey-register-status']"), "status link");
  $(window, "[data-connect='passkey-register-status']").click();
  await until(() => log.passkeyRegister === 1, "registered (a client without the split: the one-call path)");
});

test("the client opts in to Supabase's experimental passkeys", () => {
  const src = readFileSync(path.join(root, "src/connect.js"), "utf8");
  assert.match(src, /experimental: \{ passkey: true \}/);
  assert.doesNotMatch(src, /request-reset|reset_code|club_issue_reset_code/, "no self-service request, no coach code");
});

// ---- Q-38g: sign-up and the recovery code -------------------------------------------------------------------

test("Q-70: the generated username is readable and fits the username rule; passwords are long and never repeat", async () => {
  const src = readFileSync(path.join(root, "src/connect.js"), "utf8");
  assert.match(src, /function genUsername\(\) \{ return "haimunia_" \+ randomFrom\(GEN_ALPHABET, 6\); \}/);
  assert.match(src, /var GEN_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";/);
  assert.match(src, /crypto\.getRandomValues/);
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const { window, log } = await boot();
    await firstRunStart(window);
    await joinWithName(window, "דנה", "ABCD2345");
    await until(() => log.update, "account");
    assert.match(log.update.a.email, GEN_EMAIL);
    assert.match(log.update.a.email.split("@")[0], /^[a-z0-9_]{3,24}$/);
    seen.add(log.update.a.password);
  }
  assert.equal(seen.size, 3);
});

test("the recovery card: one tap to share (username and code), saved marks it, seen again from status, gone on sign-out", async () => {
  const { window } = await boot({ backend: { member: true, profile: { display_name: "דנה", emoji: "💪" } } });
  await firstRunStart(window);
  await joinWithName(window, "דנה", "ABCD2345");
  await until(() => $(window, "#connectRecoveryCode"), "card");
  // jsdom has no canvas, so the text goes to the share sheet; a phone gets the picture.
  const shared = [];
  Object.defineProperty(window.navigator, "share", { value: async (d) => { shared.push(d); }, configurable: true });
  $(window, "[data-connect='share-code']").click();
  await until(() => shared.length === 1, "shared");
  assert.match(shared[0].text, /ABCD-EFGH-JKLM-NPQR/);
  assert.match(shared[0].text, /שם המשתמש: haimunia_/);
  await until(async () => true, "tick"); await wait(30);
  assert.equal(await window.dbGetSetting("haimunia:recoverySaved"), true, "saved");
  assert.equal(await window.dbGetSetting("haimunia:recoveryCode"), "ABCD-EFGH-JKLM-NPQR", "kept on this phone");
  $(window, "[data-connect='card-done']").click();
  await until(() => $(window, "[data-connect='restore-skip']"), "screen 4");
  $(window, "[data-connect='restore-skip']").click();
  window.render();
  assert.equal($(window, "#recoveryNudge"), null, "saved: no nudge on רישום");
  window.haimuniaConnect.open("status");
  await until(() => $(window, "[data-connect='go-code-view']"), "status");
  $(window, "[data-connect='go-code-view']").click();
  await until(() => $(window, "#connectRecoveryCode"), "seen again");
  assert.equal($(window, "#connectRecoveryCode").textContent, "ABCD-EFGH-JKLM-NPQR");
  assert.ok($(window, "[data-connect='go-status']"), "a way back");
  window.haimuniaConnect.open("status");
  await until(() => $(window, "[data-connect='signout']"), "status again");
  $(window, "[data-connect='signout']").click();
  await wait(50);
  assert.equal(await window.dbGetSetting("haimunia:recoveryCode"), null, "forgotten on sign-out");
});

// ---- Q-42: the guided first run --------------------------------------------------------------------------------

test("Q-70 first screen: one filled button (join), one secondary (an account), one link (without the club)", async () => {
  const { window } = await boot({ standalone: true });
  await firstRunInstalled(window);
  const body = $(window, "#connectBody");
  assert.equal(body.querySelectorAll("button.save-btn, button[type=submit]").length, 1, "one primary button");
  assert.equal(body.querySelector("button.save-btn").textContent, "הצטרפות למועדון");
  assert.ok(body.querySelector("[data-connect='go-login'].chip-btn"), "the secondary: an existing account");
  assert.ok(body.querySelector("[data-connect='offline'].link-btn"), "without the club");
  assert.equal(body.querySelectorAll("input").length, 0, "nothing to type yet");
});

test("no screen tells a member to ask the coach; they are told where the code is", () => {
  const src = readFileSync(path.join(root, "src/connect.js"), "utf8");
  assert.doesNotMatch(src, /מהמאמן|מבקשים .*מהמאמן|שקיבלתם מהמאמן/);
  assert.match(src, /בקבוצת המועדון, או ב-QR שבמועדון/);
});

test("a 21-character transfer code typed in the join field goes to the transfer screen, filled in", async () => {
  const { window, log } = await boot({ standalone: true });
  await firstRunInstalled(window);
  const code = window.haimuniaTransfer.encodeCode(new Uint8Array(13).fill(7));
  $(window, "[data-connect='go-join-name']").click();
  setVal(window, "displayName", "דנה");
  setVal(window, "code", code.replace(/-/g, "").toLowerCase());
  submit(window);
  await until(() => $(window, "#transferOverlay").classList.contains("open"), "transfer");
  assert.equal($(window, "#transferCode").value, window.haimuniaTransfer.groupCode(code));
  assert.equal(open(window), false, "the connect dialog closed");
  assert.deepEqual(log.rpc, [], "nothing sent to join");
});

test("an 8-character join code typed in the transfer field goes to joining the club", async () => {
  const { window } = await boot({ standalone: true });
  await firstRunInstalled(window);
  window.haimuniaConnect.close();
  window.haimuniaTransfer.open("take");
  $(window, "#transferCode").value = "abcd-2345";
  $(window, "[data-transfer-form]").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await until(() => open(window) && $(window, "#connectBody [name='displayName']") && $(window, "#connectCodeReady"), "on to the name, with the code kept");
  assert.equal($(window, "#transferOverlay").classList.contains("open"), false);
});

test("install steps per browser: WhatsApp's in-app browser, iOS 26 Safari, Samsung Internet; Android cannot go on in the browser", async () => {
  const cases = [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 WhatsApp/2.24", (w) => assert.ok($(w, "#connectInAppWarning"), "WhatsApp: open in Safari or Chrome first")],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1", (w) => assert.match($(w, "#connectInstallSteps").textContent, /⋯/, "iOS 26: Share is behind ⋯")],
    ["Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121 Mobile Safari/537.36", (w) => assert.match($(w, "#connectInstallSteps").textContent, /הוספת דף ל/, "Samsung Internet's own menu")],
  ];
  for (const [ua, check] of cases) {
    const { window } = await boot({ url: "https://haimunia.pages.dev/#j=ABCD2345", ua });
    await until(() => $(window, "#connectJoinCode"), "install screen " + ua.slice(0, 30));
    check(window);
    if (/Android/.test(ua)) assert.equal($(window, "[data-connect='install-skip']"), null, "no continue-in-browser on Android");
  }
});

test("where the browser offers it, one 'התקנה' button replaces the steps", async () => {
  const { window } = await boot({ url: "https://haimunia.pages.dev/#j=ABCD2345", ua: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36" });
  let prompted = 0;
  // The browser's own event, which app.js keeps for its install button.
  const evt = new window.Event("beforeinstallprompt", { cancelable: true });
  evt.prompt = () => { window.__prompted = (window.__prompted || 0) + 1; };
  evt.userChoice = Promise.resolve({ outcome: "accepted" });
  window.dispatchEvent(evt);
  window.haimuniaConnect.open("install");
  await until(() => $(window, "[data-connect='install-prompt']"), "install button");
  assert.equal($(window, "#connectInstallSteps"), null);
  $(window, "[data-connect='install-prompt']").click();
  await until(() => window.__prompted === 1, "prompted");
  prompted = window.__prompted;
  assert.equal(prompted, 1);
});

test("the first sign-in on an empty installed app offers the transfer code and the backup file, once", async () => {
  const { window } = await boot({ standalone: true });
  await firstRunInstalled(window);
  $(window, "[data-connect='go-login']").click();
  setVal(window, "username", "dana_k"); setVal(window, "password", "abcdefghij");
  submit(window);
  await until(() => $(window, "[data-connect='restore-transfer']"), "restore offer");
  assert.ok($(window, "[data-connect='restore-file']"));
  $(window, "[data-connect='restore-transfer']").click();
  await until(() => $(window, "#transferOverlay").classList.contains("open"), "transfer opened");
  assert.equal(await window.dbGetSetting("haimunia:restoreOffered"), true, "asked once");
});


// Q-52: the passkey button is named for the platform, and with a client that splits the ceremony the challenge is
// fetched before the button shows, so the tap starts navigator.credentials.get with nothing awaited first.
test("Q-52: the passkey button says טביעת אצבע או נעילת מסך off Apple, Face ID on an iPhone", async () => {
  const a = await signedOutDevice();
  assert.match(a.window.document.querySelector("[data-connect='passkey-signin']").textContent, /טביעת אצבע או נעילת מסך/);
  const b = await signedOutDevice({ ios: true });
  assert.match(b.window.document.querySelector("[data-connect='passkey-signin']").textContent, /Face ID/);
});

test("Q-52: split ceremony: challenge ready before the button, credentials.get called inside the tap, then verify", async () => {
  const { window, log } = await signedOutDevice({ ios: true });
  const c = await window.haimuniaConnect.getClient();
  let started = 0, verified = null;
  c.auth._startPasskeyAuthentication = async () => { started++; return { data: { challenge_id: "ch1", options: { challenge: "AAAA", rpId: "haimunia.pages.dev", allowCredentials: [] } }, error: null }; };
  c.auth._verifyPasskeyAuthentication = async (a) => { verified = a; return { data: { user: DANA }, error: null }; };
  let getCalls = 0;
  const fakeCred = { id: "cred1", rawId: new Uint8Array([1, 2]).buffer, type: "public-key", response: { clientDataJSON: new Uint8Array([3]).buffer, authenticatorData: new Uint8Array([4]).buffer, signature: new Uint8Array([5]).buffer, userHandle: null }, getClientExtensionResults: () => ({}) };
  Object.defineProperty(window.navigator, "credentials", { value: { get: () => { getCalls++; return Promise.resolve(fakeCred); }, store: async () => {} }, configurable: true });
  window.haimuniaConnect.open("login");
  await until(() => started === 1 && window.document.querySelector("#connectBody [data-connect='passkey-signin']"), "button after the challenge");
  window.document.querySelector("#connectBody [data-connect='passkey-signin']").click();
  assert.equal(getCalls, 1, "credentials.get ran synchronously inside the tap");
  await until(() => verified, "verified");
  assert.equal(verified.challengeId, "ch1");
  assert.equal(verified.credential.id, "cred1");
  assert.ok(log, "booted");
});

// Q-83: the sign-in screen never waits on a server step without a limit (lab D: "רגע…" for 30 s+).
const Q83_CRED = () => ({ id: "cred1", rawId: new Uint8Array([1, 2]).buffer, type: "public-key", response: { clientDataJSON: new Uint8Array([3]).buffer, authenticatorData: new Uint8Array([4]).buffer, signature: new Uint8Array([5]).buffer, userHandle: null }, getClientExtensionResults: () => ({}) });
test("Q-83: a passkey verify that never answers: the screen leaves 'רגע…', says so, offers 'נסו שוב', and no second challenge is fetched meanwhile", async () => {
  const { window } = await signedOutDevice({ ios: true });
  window.haimuniaConnect._setStepLimit(200);
  const c = await window.haimuniaConnect.getClient();
  let started = 0;
  c.auth._startPasskeyAuthentication = async () => { started++; return { data: { challenge_id: "ch" + started, options: { challenge: "AAAA", rpId: "haimunia.pages.dev", allowCredentials: [] } }, error: null }; };
  c.auth._verifyPasskeyAuthentication = () => new Promise(() => {}); // never answers
  Object.defineProperty(window.navigator, "credentials", { value: { get: () => Promise.resolve(Q83_CRED()), store: async () => {} }, configurable: true });
  window.haimuniaConnect.open("login");
  await until(() => window.document.querySelector("#connectBody [data-connect='passkey-signin']"), "button");
  window.document.querySelector("#connectBody [data-connect='passkey-signin']").click();
  await until(() => /רגע/.test(window.document.getElementById("connectBody").textContent), "busy");
  assert.equal(started, 1, "no second challenge while the verify is under way");
  await until(() => !/רגע…/.test(window.document.getElementById("connectBody").textContent) && /חיבור|נסו|לנסות/.test(window.document.getElementById("connectBody").textContent), "out of the busy state");
  await until(() => window.document.querySelector("#connectBody [data-connect='passkey-signin']"), "the button is back");
  assert.match(window.document.querySelector("#connectBody [data-connect='passkey-signin']").textContent, /נסו שוב עם Face ID/);
  window.haimuniaConnect._setStepLimit(0);
});

test("Q-83: tapping the button while the quiet autofill offer waits aborts that offer and starts the ceremony at once", async () => {
  const { window } = await signedOutDevice({ ios: true });
  const c = await window.haimuniaConnect.getClient();
  c.auth._startPasskeyAuthentication = async () => ({ data: { challenge_id: "ch1", options: { challenge: "AAAA", rpId: "haimunia.pages.dev", allowCredentials: [] } }, error: null });
  let verified = null;
  c.auth._verifyPasskeyAuthentication = async (a) => { verified = a; return { data: { user: DANA }, error: null }; };
  const calls = [];
  Object.defineProperty(window.navigator, "credentials", { value: {
    get: (o) => { calls.push(o); if (o.mediation === "conditional") return new Promise((_, reject) => o.signal.addEventListener("abort", () => reject(new window.DOMException("aborted", "AbortError")))); return Promise.resolve(Q83_CRED()); },
    store: async () => {} }, configurable: true });
  window.PublicKeyCredential = window.PublicKeyCredential || function () {};
  window.PublicKeyCredential.isConditionalMediationAvailable = async () => true;
  window.haimuniaConnect.open("login");
  await until(() => calls.some((o) => o.mediation === "conditional"), "the quiet offer is waiting");
  const cond = calls.find((o) => o.mediation === "conditional");
  window.document.querySelector("#connectBody [data-connect='passkey-signin']").click();
  assert.equal(cond.signal.aborted, true, "the waiting offer is aborted by the tap");
  assert.ok(calls.some((o) => o.mediation !== "conditional"), "the tap's own ceremony started");
  await until(() => verified, "verified");
});

test("Q-83: the account load after a good verify is limited too: a hang ends in the connection message", async () => {
  const { window } = await signedOutDevice({ ios: true });
  window.haimuniaConnect._setStepLimit(200);
  const c = await window.haimuniaConnect.getClient();
  c.auth._startPasskeyAuthentication = async () => ({ data: { challenge_id: "ch1", options: { challenge: "AAAA", rpId: "haimunia.pages.dev", allowCredentials: [] } }, error: null });
  c.auth._verifyPasskeyAuthentication = async () => ({ data: { user: DANA }, error: null });
  c.auth.getSession = () => new Promise(() => {}); // the account load never finishes
  Object.defineProperty(window.navigator, "credentials", { value: { get: () => Promise.resolve(Q83_CRED()), store: async () => {} }, configurable: true });
  window.haimuniaConnect.open("login");
  await until(() => window.document.querySelector("#connectBody [data-connect='passkey-signin']"), "button");
  window.document.querySelector("#connectBody [data-connect='passkey-signin']").click();
  await until(() => !/רגע…/.test(window.document.getElementById("connectBody").textContent) && /חיבור|לנסות/.test(window.document.getElementById("connectBody").textContent), "out of the busy state");
  window.haimuniaConnect._setStepLimit(0);
});
