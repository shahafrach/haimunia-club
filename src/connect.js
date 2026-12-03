"use strict";
// ---- Connected mode: sign in with a username, join the club ----------------------
//
// OFF UNTIL THE MEMBER CHOOSES IT. Opening the app never touches the network for
// anyone who stayed offline: the Supabase library (vendor/supabase.js) and the
// Turnstile script are loaded only after a member taps "connect" (or on a device
// that already chose to be connected). The private log never leaves the phone;
// this module only handles who the member is and whether they are in the club.
//
// Sign-in is a username mapped to a synthetic address that can never receive mail
// (no email, no phone). Q-70: joining is one typed field. The first launch offers
// three choices; 'הצטרפות למועדון' asks only the name (the club code comes from the
// link, the cookie Safari left, or one paste), and its tap makes the account (a
// generated username and a random password nobody sees), joins the club, saves the
// name and fetches a Face ID challenge. A second tap, 'אישור עם Face ID', starts
// the ceremony at once. Without Face ID, the recovery card (username + code) is
// shown at once. Then 'יש לך אימונים קודמים?', then רישום. The backend is in
// haimuniya/haimunia-app-demo.
//
// Classic script, one IIFE, exports window.haimuniaConnect. It reads esc, bidiText,
// ICONS-free markup, dbGetSetting/dbSetSetting, userName and showToast from the
// shared scope, only inside function bodies.
(function () {
  var CHOICE_KEY = "haimunia:connectChoice"; // "offline" | "connected"
  // Q-79: the last membership this device saw (true in the club, false not), in the settings store like the choice.
  // A hint only: the account load overwrites it. Until it is read, a device with a stored session is "unknown".
  var MEMBER_KEY = "haimunia:clubMember";
  var AUTH_STORAGE_KEY = "haimunia:auth";
  var TURNSTILE_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  var USERNAME_RE = /^[a-z0-9_]{3,24}$/;
  var TOKEN_RE = /^[0-9a-f]{64}$/;
  // Q-37: the club link's short code (backend 202611180002): 8 of 31 characters, no 0, O, 1, I, L.
  var CODE_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
  var USERNAME_RULE = "3 עד 24 אותיות אנגליות קטנות, ספרות או קו תחתון";
  // Q-38g (owner, 2026-11-18): length is the whole rule, the same on the server (haimunia-app-demo #189).
  var PASSWORD_RULE = "לפחות 10 תווים";
  var RECOVERY_CODE_KEY = "haimunia:recoveryCode";
  var APP_NAME = "club";
  // Q-70: the first run.
  var INVITE_COOKIE = "hm_join";             // the plain 8-character club code, Safari -> the installed app
  var INVITE_MAX_AGE = 7 * 24 * 3600;        // a week; cleared as soon as the member is in the club
  var ONBOARD_KEY = "haimunia:onboardStep";  // "secure" (Face ID or the card still ahead), "migrate", or none
  var RECOVERY_SAVED_KEY = "haimunia:recoverySaved"; // false for an account made here until the card is saved
  var HANDOFF_PROBED_KEY = "haimunia:handoffProbed";
  var GEN_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
  var PW_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

  var S = {
    view: "", busy: false, error: "", errors: {}, drafts: {},
    code: "", saved: false, copied: false,
    user: null, profile: null, inClub: null, // inClub: null = unknown
    clubId: null, role: null, clubName: "",
    choice: null, firstRun: false, offline: false,
    onboard: null, recoverySaved: true, hasCode: false,
  };
  var client = null;
  var libPromise = null;
  var scriptPromises = {};
  var joinToken = null; // the link's token or code, in memory only, never stored or sent anywhere but join_circle
  var cookieToken = ""; // Q-70: the code the link page left in a cookie, read at start; used only before any choice
  var opener = null;

  function cfg() { return (window.HAIMUNIA_CONFIG && window.HAIMUNIA_CONFIG.cloud) || null; }
  function enabled() { var c = cfg(); return !!(c && c.supabaseUrl && c.supabasePublishableKey); }
  function el(id) { return document.getElementById(id); }
  function isOpen() { var o = el("connectOverlay"); return !!(o && o.classList.contains("open")); }

  // ---- The fixed link ------------------------------------------------------------
  // The short link "#j=<8-character code>" (Q-37), and the long "#join=<64 hex>", "#invite=<64 hex>" or
  // "#<64 hex>". Typed or pasted text may also be the code alone: any case, with spaces or dashes. Only the
  // fragment is read: it never reaches a server or a log. It is taken out of the address bar at once.
  function normCode(text) { return String(text == null ? "" : text).replace(/[\s\-\u2010-\u2015\u2212]/g, "").toUpperCase(); }
  function isCode(t) { return typeof t === "string" && CODE_RE.test(t); }
  function parseToken(text) {
    var raw = String(text == null ? "" : text).trim();
    if (!raw) return null;
    var at = raw.indexOf("#");
    var h = at >= 0 ? raw.slice(at + 1) : raw;
    var eq = h.indexOf("=");
    if (eq >= 0) {
      var key = h.slice(0, eq).toLowerCase();
      var val = h.slice(eq + 1);
      if (key === "j") { var c = normCode(val); return isCode(c) ? c : null; }
      if (key !== "join" && key !== "invite") return null;
      h = val.trim().toLowerCase();
      return TOKEN_RE.test(h) ? h : null;
    }
    if (at >= 0 || TOKEN_RE.test(raw.toLowerCase())) { h = h.trim().toLowerCase(); return TOKEN_RE.test(h) ? h : null; }
    var code = normCode(raw);
    return isCode(code) ? code : null;
  }
  function installed() { return typeof isStandalone === "function" ? !!isStandalone() : false; }
  function onIOS() { return typeof isIOSDevice === "function" ? !!isIOSDevice() : false; }
  // Q-70 (2): iOS 17.2+ copies Safari's cookies into a Home Screen app once, when it is installed, so the code the
  // link page left here is the installed app's first-launch code. Plain code, a week, Lax, Secure; only read while
  // this device has not chosen, and cleared on joining. probeHandoff measures whether it arrived.
  function setInviteCookie(code) {
    if (!isCode(code)) return;
    try { document.cookie = INVITE_COOKIE + "=" + code + "; Max-Age=" + INVITE_MAX_AGE + "; Path=/; SameSite=Lax; Secure"; } catch (e) {}
  }
  function readInviteCookie() {
    try {
      var m = String(document.cookie || "").match(/(?:^|;\s*)hm_join=([^;]*)/);
      var code = m ? normCode(decodeURIComponent(m[1])) : "";
      return isCode(code) ? code : "";
    } catch (e) { return ""; }
  }
  function clearInviteCookie() { try { document.cookie = INVITE_COOKIE + "=; Max-Age=0; Path=/; SameSite=Lax; Secure"; } catch (e) {} }
  function takeTokenFromAddress() {
    var t = parseToken(location.hash);
    if (!t) return;
    joinToken = t;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  }

  // ---- Loading the two outside pieces, on demand ------------------------------------
  function loadScript(src, key) {
    if (scriptPromises[key]) return scriptPromises[key];
    if ((key === "supabase" && window.supabase) || (key === "turnstile" && window.turnstile)) return Promise.resolve();
    scriptPromises[key] = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src; s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { delete scriptPromises[key]; reject(new Error("load failed: " + key)); };
      document.head.appendChild(s);
    });
    return scriptPromises[key];
  }
  function getClient() {
    if (client) return Promise.resolve(client);
    if (!enabled()) return Promise.reject(new Error("not configured"));
    if (!libPromise) {
      libPromise = loadScript("./vendor/supabase.js", "supabase").then(function () {
        var c = cfg();
        client = window.supabase.createClient(c.supabaseUrl, c.supabasePublishableKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH_STORAGE_KEY,
            // Q-38c: Supabase's native passkeys (Face ID / Touch ID). Experimental: opt-in, see decisions.md.
            experimental: { passkey: true } },
        });
        return client;
      }).catch(function (e) { libPromise = null; throw e; });
    }
    return libPromise;
  }

  // Turnstile: an invisible, single-use token for each sign-up / sign-in call. A failed
  // challenge blocks the call; it never falls through to one without a token.
  function captchaToken() {
    var c = cfg();
    if (!c || !c.captchaSiteKey) return Promise.resolve(undefined);
    return loadScript(TURNSTILE_URL, "turnstile").then(function () {
      return new Promise(function (resolve, reject) {
        var api = window.turnstile;
        if (!api || typeof api.render !== "function") return reject(new Error("captcha unavailable"));
        var host = document.createElement("div");
        host.style.display = "none";
        document.body.appendChild(host);
        var done = false;
        function finish(fn, v) { if (done) return; done = true; clearTimeout(timer); try { host.remove(); } catch (e) {} fn(v); }
        var timer = setTimeout(function () { finish(reject, new Error("captcha timed out")); }, 20000);
        try {
          api.render(host, {
            sitekey: c.captchaSiteKey, size: "invisible",
            callback: function (t) { finish(resolve, t); },
            "error-callback": function () { finish(reject, new Error("captcha failed")); },
            "expired-callback": function () { finish(reject, new Error("captcha expired")); },
          });
          if (typeof api.execute === "function") api.execute(host);
        } catch (e) { finish(reject, e); }
      });
    });
  }
  function withCaptcha(fn) {
    return captchaToken().then(fn, function () { return { error: { message: "captcha_failed" } }; });
  }

  // ---- Rules -----------------------------------------------------------------------
  function normUser(v) { return String(v || "").trim().toLowerCase(); }
  function usernameError(v) {
    var u = normUser(v);
    if (!u) return "יש להזין שם לכניסה";
    if (u.length < 3) return "שם הכניסה קצר מדי. צריך " + USERNAME_RULE + ".";
    if (u.length > 24) return "שם הכניסה ארוך מדי. צריך " + USERNAME_RULE + ".";
    if (!USERNAME_RE.test(u)) return "בשם הכניסה אפשר להשתמש באותיות אנגליות, בספרות ובקו תחתון בלבד.";
    return "";
  }
  function passwordError(v) {
    var p = String(v || "");
    if (!p) return "יש להזין סיסמה";
    if (p.length < 10) return "הסיסמה קצרה מדי. צריך " + PASSWORD_RULE + ".";
    if (p.length > 72) return "הסיסמה ארוכה מדי. אפשר עד 72 תווים.";
    return "";
  }
  function toEmail(u) { return u + "@members.haimuniya.invalid"; }
  function track(event) { try { if (window.HaimuniaUsage) window.HaimuniaUsage.count(event); } catch (e) {} }
  // Rejection sampling: every symbol equally likely.
  function randomFrom(alphabet, n) {
    var out = "", limit = 256 - (256 % alphabet.length);
    while (out.length < n) {
      var bytes = new Uint8Array(n * 2);
      crypto.getRandomValues(bytes);
      for (var i = 0; i < bytes.length && out.length < n; i++) if (bytes[i] < limit) out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  }
  // Q-70 (5): readable, within USERNAME_RE, never typed: it is printed on the recovery card.
  function genUsername() { return "haimunia_" + randomFrom(GEN_ALPHABET, 6); }
  // 28 symbols of 57 (about 163 bits), never shown or kept: the way back in is Face ID or the recovery card.
  function genPassword() { return randomFrom(PW_ALPHABET, 28); }
  function setOnboard(step) { S.touched = true; S.onboard = step || null; try { dbSetSetting(ONBOARD_KEY, step || null).catch(function () {}); } catch (e) {} }
  function setRecoverySaved(v) { S.touched = true; S.recoverySaved = !!v; try { dbSetSetting(RECOVERY_SAVED_KEY, !!v).catch(function () {}); } catch (e) {} changed(); }
  function markRecoverySaved() { if (!S.recoverySaved) track("recovery_saved"); setRecoverySaved(true); }
  function currentUsername() { return S.user && S.user.email ? String(S.user.email).split("@")[0] : ""; }
  function isRateLimit(err) { return !!err && (err.status === 429 || /rate.?limit|too many/i.test(String(err.message || err.code || ""))); }
  // Q-83: no screen waits on a network call without a limit. 15 s, then the call counts as a lost connection
  // ("timed_out" is one of isNetwork's words), the screen leaves "רגע…" and says so, and the member can try again.
  // (Lab D, demo run 46925021573: the sign-in screen stayed on "רגע…" for 30 s+.) The ceremony itself (Face ID,
  // the member choosing) is never limited: only the server steps around it.
  var STEP_LIMIT_MS = 15000;
  // Q-83: this message was removed in 5a04865 while four places kept using it, so a lost connection during a passkey
  // sign-in, "שכחתי סיסמה" or the recovery card threw a ReferenceError instead of saying so, and the screen stayed on
  // "רגע…". test/connect.test.mjs (Q-83) reaches every one of those paths.
  var NET_FAIL = "אין חיבור כרגע. בדקו את האינטרנט ונסו שוב.";
  function withLimit(promise, step) {
    var timer;
    var limit = new Promise(function (_, reject) {
      timer = setTimeout(function () { var e = new Error("timed_out: " + step); e.name = "AuthRetryableFetchError"; reject(e); }, STEP_LIMIT_MS);
    });
    return Promise.race([Promise.resolve(promise), limit]).finally(function () { clearTimeout(timer); });
  }
  function isNetwork(err) { return !!err && (/failed to fetch|network|load failed|timed_out|not configured/i.test(String(err.message || "")) || err.name === "AuthRetryableFetchError"); }
  function authErrorText(err) {
    if (!err) return "";
    if (err.message === "captcha_failed") return "אימות האבטחה נכשל, נסו שוב";
    if (isRateLimit(err)) return "יותר מדי הרשמות כרגע, נסו שוב בעוד שעה";
    if (isNetwork(err)) return "אין חיבור כרגע. בדקו את האינטרנט ונסו שוב";
    return "";
  }

  // ---- State from the server ---------------------------------------------------------
  function setChoice(v) {
    S.choice = v;
    try { dbSetSetting(CHOICE_KEY, v).catch(function () {}); } catch (e) {}
  }
  async function loadAccount() {
    var c = await getClient();
    var sess = await c.auth.getSession();
    var user = sess && sess.data && sess.data.session ? sess.data.session.user : null;
    S.user = user && !user.is_anonymous ? user : (user || null);
    S.profile = null; S.inClub = null; S.clubId = null; S.role = null; S.clubName = ""; S.shareDefaults = {};
    if (!user) { S.accountLoaded = true; rememberMember(false); changed(); return; }
    // Only the club. The same account can also be in BOX-LOG couple or friends circles, which this
    // app never shows (decisions.md, "Haimunia club").
    var m = await c.from("circle_members").select("club_id,role,share_defaults,clubs!inner(type,name)")
      .eq("user_id", user.id).eq("clubs.type", "club");
    if (m.error) throw m.error;
    S.inClub = (m.data || []).length > 0;
    rememberMember(S.inClub);
    if (S.inClub) {
      S.clubId = m.data[0].club_id; S.role = m.data[0].role;
      S.clubName = (m.data[0].clubs && m.data[0].clubs.name) || "";
      S.shareDefaults = m.data[0].share_defaults && typeof m.data[0].share_defaults === "object" ? m.data[0].share_defaults : {};
    }
    var p = await c.from("profiles").select("display_name,emoji").eq("id", user.id).maybeSingle();
    if (p.error) throw p.error;
    S.profile = p.data || null;
    S.accountLoaded = true;
    changed();
  }
  function rememberMember(v) {
    var next = v === null ? null : !!v;
    if (S.memberHint === next) return; // unchanged: no write
    S.memberHint = next;
    try { dbSetSetting(MEMBER_KEY, next).catch(function () {}); } catch (e) { /* a hint only */ }
  }
  // Q-79: "member", "not" or "unknown". Unknown while this device has no answer yet: the account is still loading
  // (or could not load offline) and it never saw one. Every join prompt shows only for "not".
  function membership() {
    if (S.accountLoaded) return signedIn() && S.inClub ? "member" : "not";
    if (S.memberHint === true) return "member";
    if (S.memberHint === false) return "not";
    if (S.initDone && S.choice !== "connected") return "not"; // offline or never chose: nothing to load
    var session = null;
    try { session = localStorage.getItem(AUTH_STORAGE_KEY); } catch (e) { session = null; }
    if (!session) return "not"; // no stored session: this device cannot be signed in, so not a member here
    return "unknown";
  }
  var listeners = [];
  function changed() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }
  function signedIn() { return !!(S.user && !S.user.is_anonymous); }
  function memberName() {
    if (S.profile && S.profile.display_name) return S.profile.display_name;
    return typeof userName === "string" && userName ? userName : "";
  }

  // After any sign-in or restore: where does this member go next?
  function nextView() {
    // Q-38b: a device that chose to connect and lost its session is told so (status), never sent back to
    // the first-run choice as if it had never had an account.
    if (!signedIn()) return S.choice === "connected" ? "status" : "start";
    if (S.inClub === false) return "join";
    if (S.inClub && (!S.profile || !S.profile.display_name)) return "profile";
    return "status";
  }

  // ---- Actions -----------------------------------------------------------------------
  function fail(view, errors, text) { S.busy = false; S.view = view; S.errors = errors || {}; S.error = text || ""; paint(); }
  function formValue(form, name) { var f = form.elements[name]; return f ? String(f.value || "") : ""; }
  function keepDrafts(form) { S.drafts = {}; Array.prototype.forEach.call(form.elements, function (f) { if (f.name && f.type !== "password") S.drafts[f.name] = f.value; }); }

  // ---- Q-70: joining with one typed field ---------------------------------------------------------------
  // The 'הצטרפות' tap: an account (anonymous session with a Turnstile token, then a generated username and a
  // random password), the club, the name, a recovery code kept on this phone, and a Face ID challenge, so the next
  // tap can start the ceremony at once. A device that already has an account never makes a second one: a retry
  // after a wrong code or a lost connection reuses it. From the moment the account exists, ONBOARD_KEY says
  // "secure", so a closed app comes back to Face ID or the card, never to an account with no way back in.
  function cleanName(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }
  async function joinStatus(c, token) {
    try {
      var r = await c.rpc("join_circle", { p_token: token });
      if (r.error) return isNetwork(r.error) ? "offline" : "error";
      return r.data && typeof r.data === "object" ? String(r.data.status || "error") : "error";
    } catch (e) { return "offline"; }
  }
  async function makeAccount(c) {
    if (!S.user) {
      var anon = await withCaptcha(function (t) { return c.auth.signInAnonymously(t ? { options: { captchaToken: t } } : undefined); });
      if (anon.error) return authErrorText(anon.error) || "לא ניתן להתחבר כרגע, נסו שוב";
      S.user = anon.data && anon.data.user;
    }
    var up = null;
    // A generated name already taken (1 in 887 million) gets one more draw.
    for (var i = 0; i < 2; i++) {
      var email = toEmail(genUsername()), pw = genPassword();
      up = await withCaptcha(function (t) { return c.auth.updateUser({ email: email, password: pw }, t ? { captchaToken: t } : undefined); });
      if (!up.error || !/registered|exists|taken/i.test(String(up.error.message || ""))) break;
    }
    if (up.error) return authErrorText(up.error) || "פתיחת החשבון נכשלה, נסו שוב";
    var ref = await c.auth.refreshSession().then(function (r) { return r; }, function () { return null; });
    S.user = ref && ref.data && ref.data.session ? ref.data.session.user : (up.data && up.data.user);
    setChoice("connected");
    setOnboard("secure");
    setRecoverySaved(false);
    S.inClub = false; S.profile = null;
    return "";
  }
  async function doJoinName(form) {
    var name = cleanName(formValue(form, "displayName"));
    var raw = formValue(form, "code");
    keepDrafts(form);
    var errs = {};
    if (name.length < 2 || name.length > 40) errs.displayName = "השם צריך להיות באורך 2 עד 40 תווים.";
    var token = joinToken;
    if (!token) {
      if (raw && routeTransferCode(raw)) return;
      token = parseToken(raw);
      if (!token) errs.code = raw ? CODE_FORMAT_ERROR : "צריך את קוד המועדון: מדביקים אותו, או מקלידים 8 תווים.";
    }
    if (Object.keys(errs).length) return fail("join-name", errs);
    if (!joinToken) track("manual_code_used");
    joinToken = token;
    S.busy = true; S.error = ""; S.errors = {}; S.view = "join-name"; paint();
    try {
      var c = await getClient();
      if (!signedIn()) {
        var bad = await makeAccount(c);
        if (bad) return fail("join-name", {}, bad);
      }
      var status = await joinStatus(c, token);
      if (status !== "joined" && status !== "already_member") {
        if (status === "invalid" || status === "circle_full" || status === "too_many_circles") { joinToken = null; clearInviteCookie(); }
        return fail("join-name", {}, JOIN_TEXT[status] || JOIN_TEXT.error);
      }
      joinToken = null; clearInviteCookie();
      try { await loadAccount(); } catch (e) { S.inClub = true; }
      await saveProfile(name, (S.profile && S.profile.emoji) || "💪");
      if (typeof setMemberName === "function") setMemberName(name); // eslint-disable-line no-undef
      S.drafts = {};
      await issueCodeQuiet();
      goSecure("onboard");
    } catch (e) { fail("join-name", {}, authErrorText(e) || "לא ניתן להתחבר כרגע, נסו שוב"); }
  }
  async function issueCodeQuiet() {
    try {
      var c = await getClient();
      var r = await c.functions.invoke("issue-recovery-code", { body: {} });
      if (!r.error && r.data && typeof r.data.recovery_code === "string") { S.code = r.data.recovery_code; keepRecoveryCode(S.code); return true; }
    } catch (e) { /* the card screen offers a retry */ }
    return false;
  }

  async function issueCode() {
    S.busy = true; S.view = "code"; S.code = ""; S.saved = false; S.copied = false; S.error = ""; paint();
    try {
      var c = await getClient();
      var r = await c.functions.invoke("issue-recovery-code", { body: {} });
      if (r.error || !r.data || typeof r.data.recovery_code !== "string") throw new Error("no code");
      S.code = r.data.recovery_code;
      keepRecoveryCode(S.code);
      S.busy = false; paint();
    } catch (e) {
      // The account exists; only the code failed. Say so and let the member retry or carry on.
      S.busy = false; S.error = "לא הצלחנו ליצור קוד שחזור. בדקו את החיבור ונסו שוב."; paint();
    }
  }

  async function doLogin(form) {
    var username = normUser(formValue(form, "username"));
    var password = formValue(form, "password");
    keepDrafts(form);
    if (!username || !password) return fail("login", { password: "יש להזין שם לכניסה וסיסמה" });
    S.busy = true; S.error = ""; S.errors = {}; paint();
    try {
      var c = await getClient();
      var r = await withCaptcha(function (t) { return withLimit(c.auth.signInWithPassword({ email: toEmail(username), password: password, options: t ? { captchaToken: t } : undefined }), "sign-in"); });
      if (r.error) {
        var text = authErrorText(r.error);
        return fail("login", text ? {} : { password: "שם הכניסה או הסיסמה לא נכונים" }, text);
      }
      S.drafts = {};
      setChoice("connected");
      await withLimit(loadAccount(), "account");
      S.busy = false;
      if (await withLimit(shouldOfferRestore(), "restore")) { S.view = "restore-offer"; paint(); return; }
      S.view = nextView(); paint();
      if (S.view === "join" && joinToken) joinWithToken(joinToken);
    } catch (e) { fail("login", {}, authErrorText(e) || "לא ניתן להתחבר כרגע, נסו שוב"); }
  }

  var JOIN_TEXT = {
    invalid: "הקוד או הקישור לא תקפים. בודקים את 8 התווים ומנסים שוב. הקוד העדכני נמצא בקבוצת המועדון, או ב-QR שבמועדון.",
    circle_full: "המועדון מלא כרגע.",
    too_many_circles: "החשבון כבר חבר במספר המרבי של מועדונים וקבוצות.",
    rate_limited: "ניסיתם יותר מדי פעמים בשעה האחרונה. אפשר לנסות שוב בעוד שעה.",
    offline: "אין חיבור כרגע. אפשר לנסות שוב כשהחיבור חוזר.",
    error: "ההצטרפות לא הושלמה. אפשר לנסות שוב.",
  };
  async function joinWithToken(token) {
    if (S.busy) return;
    S.busy = true; S.error = ""; S.view = "join"; paint();
    var status = "error";
    try {
      var c = await getClient();
      var r = await c.rpc("join_circle", { p_token: token });
      if (r.error) status = isNetwork(r.error) ? "offline" : "error";
      else if (r.data && typeof r.data === "object") status = String(r.data.status || "error");
    } catch (e) { status = "offline"; }
    S.busy = false;
    if (status === "joined" || status === "already_member") {
      joinToken = null; S.drafts = {}; clearInviteCookie();
      try { await loadAccount(); } catch (e) { S.inClub = true; }
      // Q-37: the name from the welcome sheet becomes the club name, so the profile screen is skipped.
      // It still opens when there is no usable name, and the status screen can change it later.
      if (nextView() === "profile" && autoName()) await saveProfile(autoName(), "💪");
      S.view = nextView(); S.error = ""; paint();
      return;
    }
    // A token that cannot work is dropped; the others keep it for a retry.
    if (status === "invalid" || status === "circle_full" || status === "too_many_circles") joinToken = null;
    S.error = JOIN_TEXT[status] || JOIN_TEXT.error;
    paint();
  }

  // ---- Signing in and getting back in (Q-38c, Q-38d, Q-38e) ---------------------------------------------
  // Self-service only; no coach, no owner, no person. Face ID (a passkey, Supabase's native WebAuthn, relying
  // party haimunia.pages.dev) is offered right after sign-up and is the first button on every sign-in screen.
  // The password stays as a fallback. Forgot: Face ID, or the recovery code; when both are gone, a new account
  // with the club's join code (the training log is on the phone, never on the server; the old account is
  // deleted after a year without use, backend 202611180003).
  async function invokeFn(name, body) {
    try {
      var c = await getClient();
      var r = await c.functions.invoke(name, { body: body });
      if (r.error) return { ok: false, network: isNetwork(r.error) || r.error.name === "FunctionsFetchError" };
      return { ok: !!(r.data && r.data.ok), data: r.data || {} };
    } catch (e) { return { ok: false, network: true }; }
  }
  // Where the browser can store a password itself (Chrome, Android), it is offered; Safari offers from the form.
  function offerSave(username, password) {
    try {
      if (window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
        navigator.credentials.store(new window.PasswordCredential({ id: username, password: password, name: username })).catch(function () {});
      }
    } catch (e) {}
  }
  async function signInAfterReset(username, password, generated) {
    try {
      var c = await getClient();
      var r = await withCaptcha(function (t) { return withLimit(c.auth.signInWithPassword({ email: toEmail(username), password: password, options: t ? { captchaToken: t } : undefined }), "sign-in"); });
      if (r.error) return false;
      setChoice("connected");
      await withLimit(loadAccount(), "account");
      if (!generated) offerSave(username, password);
      return true;
    } catch (e) { return false; }
  }
  function newPassword(form, errs) {
    var pw = formValue(form, "password");
    if (passwordError(pw)) errs.password = passwordError(pw);
    if (pw !== formValue(form, "passwordConfirm")) errs.passwordConfirm = "הסיסמאות לא תואמות";
    return pw;
  }
  async function afterReset(username, password, newRecoveryCode) {
    var ok = await signInAfterReset(username, password);
    S.busy = false; S.drafts = {}; S.error = ""; S.errors = {};
    if (!ok) { S.drafts = { username: username }; S.view = "login"; paint(); if (typeof showToast === "function") showToast("הסיסמה הוחלפה. נכנסים עם הסיסמה החדשה."); return; }
    if (newRecoveryCode) { S.code = newRecoveryCode; keepRecoveryCode(S.code); S.saved = false; S.copied = false; S.view = "code"; paint(); return; }
    S.view = nextView(); paint();
    if (typeof showToast === "function") showToast("הסיסמה הוחלפה. אתם מחוברים.");
    if (S.view === "join" && joinToken) joinWithToken(joinToken);
  }
  async function doRecover(form) {
    var username = normUser(formValue(form, "username"));
    var code = formValue(form, "recoveryCode");
    keepDrafts(form);
    var errs = {};
    if (usernameError(username)) errs.username = usernameError(username);
    if (String(code).replace(/[^A-Za-z0-9]/g, "").length !== 16) errs.recoveryCode = "קוד השחזור הוא 16 תווים, למשל 7K2M-QX9D-4HNC-WB8F.";
    var pw = newPassword(form, errs);
    if (Object.keys(errs).length) return fail("forgot", errs);
    S.busy = true; S.error = ""; S.errors = {}; paint();
    var r = await invokeFn("recover-password", { username: username, recovery_code: code, new_password: pw });
    if (!r.ok) return fail("forgot", {}, r.network ? NET_FAIL : "שם המשתמש או קוד השחזור לא נכונים.");
    await afterReset(username, pw, typeof r.data.recovery_code === "string" ? r.data.recovery_code : "");
  }

  // Q-38g (owner): the recovery code can be seen again while signed in on this phone. It is kept in the app's
  // own settings (IndexedDB), never sent anywhere, and forgotten on sign-out, account deletion or "delete
  // everything". Whoever holds this unlocked, signed-in phone already holds the account.
  function keepRecoveryCode(code) { S.touched = true; S.hasCode = !!code; try { dbSetSetting(RECOVERY_CODE_KEY, code || null).catch(function () {}); } catch (e) {} }
  function dropRecoveryCode() { keepRecoveryCode(null); }
  async function readRecoveryCode() { try { var v = await dbGetSetting(RECOVERY_CODE_KEY); return typeof v === "string" ? v : ""; } catch (e) { return ""; } }
  // One tap: a picture of the code, to the phone's share sheet (save to Photos, send to oneself); where files
  // cannot be shared, the picture downloads; with no canvas at all, the text is shared.
  function cssVar(name) { try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (e) { return ""; } }
  function codeImageBlob(code, username) {
    return new Promise(function (resolve) {
      var c = document.createElement("canvas");
      var g = c.getContext && c.getContext("2d");
      if (!g || !c.toBlob) return resolve(null);
      c.width = 1080; c.height = 600;
      g.fillStyle = cssVar("--surface"); g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = cssVar("--chalk"); g.textAlign = "center"; g.direction = "rtl";
      g.font = "700 46px Rubik, system-ui, sans-serif"; g.fillText("כרטיס השחזור של האימוניה", 540, 120);
      if (username) { g.font = "400 36px Rubik, system-ui, sans-serif"; g.fillText("שם המשתמש: " + username, 540, 200); }
      g.direction = "ltr"; g.font = "800 72px ui-monospace, monospace"; g.fillText(code, 540, 330);
      g.direction = "rtl"; g.fillStyle = cssVar("--steel"); g.font = "400 32px Rubik, system-ui, sans-serif";
      g.fillText("שומרים במקום בטוח. איתו נכנסים לחשבון בטלפון חדש.", 540, 450);
      c.toBlob(function (b) { resolve(b); }, "image/png");
    });
  }
  function cardText(uname, code) { return "כרטיס השחזור של האימוניה" + (uname ? "\nשם המשתמש: " + uname : "") + "\nקוד השחזור: " + code; }
  async function shareRecoveryCode() {
    var code = S.code;
    if (!code) return;
    var uname = S.user && S.user.email ? String(S.user.email).split("@")[0] : "";
    var blob = await codeImageBlob(code, uname);
    try {
      if (blob && typeof File === "function") {
        var file = new File([blob], "haimunia-recovery-code.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) { await navigator.share({ files: [file], title: "כרטיס השחזור של האימוניה" }); markRecoverySaved(); paint(); return; }
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "haimunia-recovery-code.png";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 10000);
        markRecoverySaved(); paint();
        return;
      }
      if (navigator.share) { await navigator.share({ title: "כרטיס השחזור של האימוניה", text: cardText(uname, code) }); markRecoverySaved(); paint(); return; }
    } catch (e) { /* the member closed the share sheet */ return; }
    if (typeof showToast === "function") showToast("אפשר להעתיק את הקוד ולשמור אותו.");
  }

  function passkeyReady() { return !!(window.PublicKeyCredential && navigator.credentials); }
  function passkeyError(err) {
    var m = String((err && (err.code || err.error_code || err.name)) || "") + " " + String((err && err.message) || "");
    if (/NotAllowed|ABORT|cancel/i.test(m)) return "הכניסה עם " + passkeyName() + " בוטלה. אפשר לנסות שוב, או להיכנס עם הסיסמה.";
    if (/credential_not_found/i.test(m)) return "בטלפון הזה אין " + passkeyName() + " שמור לחשבון. נכנסים עם הסיסמה, ואז אפשר להפעיל " + passkeyName() + ".";
    if (isNetwork(err)) return NET_FAIL;
    return "הכניסה עם " + passkeyName() + " לא הצליחה. אפשר להיכנס עם הסיסמה.";
  }
  // Q-52: Safari keeps a tap's permission to start Face ID only until the first await, so the ceremony must start
  // inside the tap. The challenge is fetched before (preparePasskey, when a screen with the button opens) and the
  // button shows only once it is ready; the tap then calls navigator.credentials.get with nothing awaited first.
  // A client without the split calls (older vendored build, tests) keeps the one-call path.
  var PK = { prep: null, at: 0, loading: false, cond: null };
  function passkeySplit(c) { return !!(c && c.auth && c.auth._startPasskeyAuthentication && c.auth._verifyPasskeyAuthentication); }
  function passkeyName() {
    var ua = String((navigator && navigator.userAgent) || "");
    var touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
    if (/iPhone|iPad|iPod/.test(ua) || touchMac) return "Face ID";
    if (/Macintosh/.test(ua)) return "Touch ID";
    return "טביעת אצבע או נעילת מסך";
  }
  function b64uToBuf(v) {
    var b = String(v || "").replace(/-/g, "+").replace(/_/g, "/"); while (b.length % 4) b += "=";
    var bin = atob(b), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function bufToB64u(buf) {
    var bytes = new Uint8Array(buf), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function toRequestOptions(o) {
    try { if (window.PublicKeyCredential && PublicKeyCredential.parseRequestOptionsFromJSON) return PublicKeyCredential.parseRequestOptionsFromJSON(o); } catch (e) { /* by hand below */ }
    var r = Object.assign({}, o, { challenge: b64uToBuf(o.challenge) });
    if (Array.isArray(o.allowCredentials)) r.allowCredentials = o.allowCredentials.map(function (c) { return Object.assign({}, c, { id: b64uToBuf(c.id) }); });
    return r;
  }
  function credentialJSON(c) {
    try { if (c && typeof c.toJSON === "function") return c.toJSON(); } catch (e) { /* by hand below */ }
    var r = c.response;
    return { id: c.id, rawId: bufToB64u(c.rawId), type: c.type, authenticatorAttachment: c.authenticatorAttachment || null,
      clientExtensionResults: c.getClientExtensionResults ? c.getClientExtensionResults() : {},
      response: { clientDataJSON: bufToB64u(r.clientDataJSON), authenticatorData: bufToB64u(r.authenticatorData), signature: bufToB64u(r.signature), userHandle: r.userHandle ? bufToB64u(r.userHandle) : null } };
  }
  // Fetches a challenge ahead of the tap (good for two minutes), then repaints so the button appears, and starts
  // the quiet autofill offer on the username field (conditional mediation) where the browser has it.
  async function preparePasskey() {
    if (!passkeyReady() || PK.loading) return;
    if (PK.prep && Date.now() - PK.at < 120000) return;
    PK.loading = true;
    var had = !!PK.prep;
    try {
      var c = await getClient();
      if (passkeySplit(c)) {
        var r = await c.auth._startPasskeyAuthentication({ options: {} });
        PK.prep = r && r.data && r.data.options ? r.data : null; PK.at = Date.now();
      }
    } catch (e) { PK.prep = null; }
    finally { PK.loading = false; }
    if (!had && el("connectBody") && /^(login|forgot|start|status)$/.test(S.view || "start")) paint();
    startConditionalPasskey();
  }
  function startConditionalPasskey() {
    var prep = PK.prep;
    if (!prep || PK.cond || S.view !== "login" || !el("connect-username")) return;
    if (!window.PublicKeyCredential || !PublicKeyCredential.isConditionalMediationAvailable) return;
    PublicKeyCredential.isConditionalMediationAvailable().then(function (ok) {
      if (!ok || PK.cond || PK.prep !== prep) return;
      var ac = new AbortController(); PK.cond = ac;
      var p;
      try { p = navigator.credentials.get({ mediation: "conditional", publicKey: toRequestOptions(prep.options), signal: ac.signal }); } catch (e) { PK.cond = null; return; }
      p.then(function (cred) { PK.cond = null; if (cred) { PK.prep = null; S.busy = true; paint(); finishPasskey(cred, prep, "login"); } },
        function () { PK.cond = null; });
    }, function () {});
  }
  // The button: shown once the tap can start Face ID at once (a prepared challenge, or the one-call client).
  function passkeyBtn() {
    if (!passkeyReady()) return "";
    var ready = PK.prep || (client && client.auth && client.auth.signInWithPasskey && !passkeySplit(client));
    // Q-83: while a sign-in is under way, no second challenge is fetched beside it (it raced the verify).
    if (!ready) { if (!S.busy) setTimeout(preparePasskey, 0); return ""; }
    return btn((S.error ? "נסו שוב עם " : "כניסה עם ") + passkeyName(), 'data-connect="passkey-signin"');
  }
  function doPasskeySignIn() {
    if (S.busy) return;
    var from = S.view || "login";
    var prep = PK.prep;
    if (prep && client && passkeySplit(client)) {
      if (PK.cond) { try { PK.cond.abort(); } catch (e) {} PK.cond = null; }
      var p;
      // Nothing awaited before this call: it runs inside the tap.
      try { p = navigator.credentials.get({ publicKey: toRequestOptions(prep.options) }); } catch (e) { fail(from, {}, passkeyError(e)); return; }
      PK.prep = null;
      S.busy = true; S.error = ""; S.errors = {}; paint();
      p.then(function (cred) { return finishPasskey(cred, prep, from); }, function (e) { fail(from, {}, passkeyError(e)); setTimeout(preparePasskey, 0); });
      return;
    }
    legacyPasskeySignIn(from);
  }
  async function finishPasskey(cred, prep, from) {
    try {
      var c = await getClient();
      var r = await withLimit(c.auth._verifyPasskeyAuthentication({ challengeId: prep.challenge_id, credential: credentialJSON(cred) }), "passkey-verify");
      if (r && r.error) { setTimeout(preparePasskey, 0); return fail(from, {}, passkeyError(r.error)); }
      await afterPasskeySignIn();
    } catch (e) { setTimeout(preparePasskey, 0); fail(from, {}, passkeyError(e)); }
  }
  async function afterPasskeySignIn() {
    setChoice("connected");
    await withLimit(loadAccount(), "account");
    S.busy = false; S.drafts = {};
    if (await withLimit(shouldOfferRestore(), "restore")) { S.view = "restore-offer"; paint(); return; }
    S.view = nextView(); paint();
    if (S.view === "join" && joinToken) joinWithToken(joinToken);
  }
  async function legacyPasskeySignIn(from) {
    S.busy = true; S.error = ""; S.errors = {}; paint();
    try {
      var c = await getClient();
      if (!c.auth.signInWithPasskey) return fail(from, {}, "הכניסה עם " + passkeyName() + " לא זמינה כאן. אפשר להיכנס עם הסיסמה.");
      var r = await c.auth.signInWithPasskey();
      if (r.error) return fail(from, {}, passkeyError(r.error));
      await afterPasskeySignIn();
    } catch (e) { fail(from, {}, passkeyError(e)); }
  }
  // ---- Q-70: turning Face ID on, in the tap ------------------------------------------------------------
  // The same split as the sign-in (Q-52): the registration challenge is fetched before the button shows, and the
  // tap calls navigator.credentials.create with nothing awaited first. The one-call registerPasskey awaited its
  // own fetch first, so on an iPhone it lost the tap and never started Face ID (the step after sign-up up to 3.22).
  var RG = { prep: null, at: 0, loading: false, failed: false };
  function regSplit(c) { return !!(c && c.auth && c.auth._startPasskeyRegistration && c.auth._verifyPasskeyRegistration); }
  function canRegister() { return passkeyReady() && !!client && (regSplit(client) || !!(client.auth && client.auth.registerPasskey)); }
  async function prepareRegistration() {
    if (!passkeyReady() || RG.loading || !signedIn()) return;
    if (RG.prep && Date.now() - RG.at < 120000) return;
    RG.loading = true; RG.failed = false;
    try {
      var c = await getClient();
      if (regSplit(c)) {
        var r = await c.auth._startPasskeyRegistration();
        RG.prep = r && !r.error && r.data && r.data.options ? r.data : null; RG.at = Date.now();
        RG.failed = !RG.prep;
      }
    } catch (e) { RG.prep = null; RG.failed = true; }
    finally { RG.loading = false; }
    if (isOpen() && (S.view === "secure" || S.view === "status")) paint();
  }
  function toCreationOptions(o, label) {
    var r = null;
    try { if (window.PublicKeyCredential && PublicKeyCredential.parseCreationOptionsFromJSON) r = PublicKeyCredential.parseCreationOptionsFromJSON(o); } catch (e) { r = null; }
    if (!r) {
      r = Object.assign({}, o, { challenge: b64uToBuf(o.challenge), user: Object.assign({}, o.user, { id: b64uToBuf(o.user && o.user.id) }) });
      if (Array.isArray(o.excludeCredentials)) r.excludeCredentials = o.excludeCredentials.map(function (c) { return Object.assign({}, c, { id: b64uToBuf(c.id) }); });
    }
    // Q-70 (5): the phone's sheet and its passwords list show user.name and user.displayName, which Supabase fills
    // with the synthetic address. They are labels only: the account is user.id, which stays the server's, and
    // neither name is part of what the server verifies. So the member's own name goes there.
    if (label && r.user) r.user = Object.assign({}, r.user, { name: label, displayName: label });
    return r;
  }
  function regJSON(c) {
    try { if (c && typeof c.toJSON === "function") return c.toJSON(); } catch (e) { /* by hand below */ }
    var r = c.response;
    return { id: c.id, rawId: c.id, type: c.type || "public-key", authenticatorAttachment: c.authenticatorAttachment || undefined,
      clientExtensionResults: c.getClientExtensionResults ? c.getClientExtensionResults() : {},
      response: { attestationObject: bufToB64u(r.attestationObject), clientDataJSON: bufToB64u(r.clientDataJSON) } };
  }
  function passkeyLabel() {
    var n = cleanName(memberName()).slice(0, 40);
    return n ? n + " · האימוניה" : currentUsername();
  }
  // done(ok) runs after the answer. Without the split calls (an older vendored build, tests) the one-call path.
  function doPasskeyCreate(done) {
    if (S.busy) return;
    var prep = RG.prep;
    if (!prep || !client || !regSplit(client)) { legacyRegister(done); return; }
    track("passkey_started");
    var p;
    // Nothing awaited before this call: it runs inside the tap.
    try { p = navigator.credentials.create({ publicKey: toCreationOptions(prep.options, passkeyLabel()) }); }
    catch (e) { RG.prep = null; track("passkey_cancelled"); done(false); return; }
    RG.prep = null;
    S.busy = true; S.error = ""; paint();
    p.then(function (cred) {
      if (!cred) throw new Error("NotAllowedError");
      return client.auth._verifyPasskeyRegistration({ challengeId: prep.challenge_id, credential: regJSON(cred) });
    }).then(function (r) {
      if (r && r.error) throw r.error;
      S.busy = false; track("passkey_completed"); done(true);
    }, function () { S.busy = false; track("passkey_cancelled"); done(false); });
  }
  async function legacyRegister(done) {
    var ok = false;
    track("passkey_started");
    try {
      var c = await getClient();
      if (c.auth.registerPasskey) { var r = await c.auth.registerPasskey(); ok = !r.error; }
    } catch (e) { ok = false; }
    track(ok ? "passkey_completed" : "passkey_cancelled");
    done(ok);
  }
  // From the status screen: the answer is a toast; a cancel changes nothing.
  function registerFromStatus() {
    doPasskeyCreate(function (ok) {
      if (typeof showToast === "function") showToast(ok ? "" + passkeyName() + " הופעל. בפעם הבאה נכנסים במבט." : "" + passkeyName() + " לא הופעל. אפשר לנסות שוב במסך המועדון.");
      paint(); setTimeout(prepareRegistration, 0);
    });
  }
  // ---- Q-70: after the account: Face ID, else the card; then the old log; then רישום ----------------------
  // from: "onboard" (the first run), "recover" (the card's sign-in: the new card must be seen after), or "code"
  // (after a password reset's code screen).
  function goSecure(from) {
    S.busy = false; S.error = ""; S.secureFrom = from || "onboard";
    if (canRegister()) { S.view = "secure"; paint(); prepareRegistration(); return; }
    if (S.secureFrom === "code") { afterCodeScreen(); return; }
    // No Face ID on this device: the same account, and the card is the way back, shown at once.
    S.view = "card"; paint();
  }
  function secureDone(ok) {
    if (!ok) setTimeout(prepareRegistration, 0); // a fresh challenge for the retry
    if (S.secureFrom === "code") {
      if (typeof showToast === "function") showToast(ok ? passkeyName() + " הופעל. בפעם הבאה נכנסים במבט." : passkeyName() + " לא הופעל. אפשר להפעיל אחר כך במסך המועדון.");
      afterCodeScreen(); return;
    }
    if (ok && S.secureFrom === "onboard") {
      if (typeof showToast === "function") showToast(passkeyName() + " הופעל. בפעם הבאה נכנסים במבט.");
      goMigrate(); return;
    }
    // A cancel, or a recovery (whose new card must be seen): the card, now.
    S.view = "card";
    S.error = ok ? "" : passkeyName() + " לא הופעל. שומרים את כרטיס השחזור, ואפשר לנסות שוב.";
    paint();
  }
  function goMigrate() {
    S.busy = false; S.error = "";
    if (typeof hasAnyMemberData === "function" && hasAnyMemberData()) { finishOnboarding(); return; } // eslint-disable-line no-undef
    setOnboard("migrate");
    S.view = "restore-offer"; paint();
  }
  function finishOnboarding() {
    setOnboard(null);
    try { dbSetSetting(RESTORE_OFFERED_KEY, true).catch(function () {}); } catch (e) {}
    track("dashboard_reached");
    try { if (typeof tab !== "undefined") tab = "add"; } catch (e) {} // eslint-disable-line no-undef
    close();
  }
  function needsRecoverySave() { return signedIn() && S.hasCode && !S.recoverySaved; }

  // ---- Q-70: getting back in with the card alone -------------------------------------------------------
  // The card's username and code; the new password is random and never shown (recover-password rotates the code,
  // ends every session and removes every passkey), then Face ID on the next tap, then the new card.
  async function doRecoverCard(form) {
    var username = normUser(formValue(form, "username"));
    var code = formValue(form, "recoveryCode");
    keepDrafts(form);
    var errs = {};
    if (usernameError(username)) errs.username = usernameError(username);
    if (String(code).replace(/[^A-Za-z0-9]/g, "").length !== 16) errs.recoveryCode = "קוד השחזור הוא 16 תווים, למשל 7K2M-QX9D-4HNC-WB8F.";
    if (Object.keys(errs).length) return fail("recover-card", errs);
    S.busy = true; S.error = ""; S.errors = {}; paint();
    var pw = genPassword();
    var r = await invokeFn("recover-password", { username: username, recovery_code: code, new_password: pw });
    if (!r.ok) return fail("recover-card", {}, r.network ? NET_FAIL : "שם המשתמש או קוד השחזור לא נכונים.");
    var ok = await signInAfterReset(username, pw, true);
    if (!ok) return fail("recover-card", {}, NET_FAIL);
    S.drafts = {};
    if (typeof r.data.recovery_code === "string") { S.code = r.data.recovery_code; keepRecoveryCode(S.code); setRecoverySaved(false); }
    goSecure("recover");
  }

  function afterCodeScreen() {
    S.code = ""; S.saved = false;
    S.view = nextView();
    if (S.view === "join" && joinToken) { joinWithToken(joinToken); } else paint();
  }

  // Q-42: a 21-character transfer code typed where the join code goes is taken to the transfer screen.
  function routeTransferCode(raw) {
    var tr = window.haimuniaTransfer;
    if (tr && tr.looksLikeTransferCode && tr.looksLikeTransferCode(raw)) { close(); tr.open("take", raw); return true; }
    return false;
  }
  // Q-42: from the transfer screen, an 8-character join code: on to joining with it.
  function joinWith(code) {
    if (!isCode(code)) return;
    joinToken = code;
    if (signedIn() && S.inClub === false) { open("join", false); joinWithToken(code); return; }
    open(signedIn() ? nextView() : "join-name", false);
  }
  // Q-42: the first sign-in on an empty installed app offers the old log back (once per device).
  var RESTORE_OFFERED_KEY = "haimunia:restoreOffered";
  async function shouldOfferRestore() {
    if (!installed() || typeof hasAnyMemberData !== "function" || hasAnyMemberData()) return false; // eslint-disable-line no-undef
    try { return !(await dbGetSetting(RESTORE_OFFERED_KEY)); } catch (e) { return false; }
  }

  var CODE_FORMAT_ERROR = "זה לא קוד הצטרפות. הקוד הוא 8 אותיות באנגלית וספרות, למשל ABCD 2345.";
  async function doJoinForm(form) {
    var raw = formValue(form, "link");
    S.drafts = { link: raw };
    var t = parseToken(raw);
    if (!t && routeTransferCode(raw)) return;
    if (!t) return fail("join", { link: CODE_FORMAT_ERROR });
    joinWithToken(t);
  }
  // Q-70: 'הדבקת קוד המועדון' reads the clipboard inside the tap (iOS needs the gesture, and asks once). The
  // field is filled in place, so the name already typed stays. A transfer code is not taken as a club code.
  function pasteCode() {
    var inp = el("connect-code"), note = el("connectPasteNote");
    var say = function (t) { if (note) note.textContent = t; };
    var none = function () { say("בלוח אין קוד מועדון. מקלידים אותו בשדה."); if (inp) { try { inp.focus(); } catch (e) {} } };
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") { none(); return; }
    var p;
    try { p = navigator.clipboard.readText(); } catch (e) { none(); return; }
    p.then(function (txt) {
      var code = parseToken(txt);
      if (!code || !isCode(code)) { none(); return; }
      if (inp) { inp.value = codeGroups(code); inp.removeAttribute("aria-invalid"); }
      say("הקוד הודבק.");
    }, none);
  }
  function autoName() {
    var n = String(typeof userName === "string" ? userName : "").replace(/\s+/g, " ").trim();
    return n.length >= 2 && n.length <= 40 ? n : "";
  }
  async function saveProfile(name, emoji) {
    try {
      var c = await getClient();
      var r = await c.from("profiles").update({ display_name: name, emoji: emoji }).eq("id", S.user.id);
      if (r.error) return false;
      await loadAccount();
      return true;
    } catch (e) { return false; }
  }

  var EMOJI_RE = /\p{Extended_Pictographic}/u;
  async function doProfile(form) {
    var name = String(formValue(form, "displayName")).replace(/\s+/g, " ").trim();
    var emoji = formValue(form, "emoji").trim();
    S.drafts = { displayName: name, emoji: emoji };
    var errs = {};
    if (name.length < 2 || name.length > 40) errs.displayName = "השם צריך להיות באורך 2 עד 40 תווים.";
    if (!emoji || Array.from(emoji).length > 16 || !EMOJI_RE.test(emoji)) errs.emoji = "בחרו אימוג׳י אחד או שניים.";
    if (Object.keys(errs).length) return fail("profile", errs);
    S.busy = true; S.error = ""; S.errors = {}; paint();
    if (!(await saveProfile(name, emoji))) return fail("profile", {}, "שמירת הפרופיל נכשלה, נסו שוב");
    S.drafts = {};
    S.busy = false; S.view = nextView(); paint();
  }

  async function doSignOut() {
    try { var c = await getClient(); await c.auth.signOut(); } catch (e) {}
    dropRecoveryCode();
    S.user = null; S.profile = null; S.inClub = null; S.clubId = null; S.role = null; S.drafts = {};
    S.accountLoaded = false; rememberMember(null);
    changed();
    setChoice("offline");
    S.view = "start"; paint();
    if (typeof showToast === "function") showToast("התנתקתם. האימונים נשארים בטלפון.");
  }
  // Account deletion (backend delete_my_account, haimunia-app-demo 202611150002): the server deletes the
  // account, the club profile, every membership, every post, the reactions given, push subscriptions and
  // notifications, at once. The training log on this phone is not touched. After it, the device is offline:
  // the session is dropped locally (the user no longer exists on the server) and the choice is "offline".
  var DELETE_TEXT = {
    rate_limited: "ניסיתם יותר מדי פעמים בשעה האחרונה. אפשר לנסות שוב בעוד שעה.",
    offline: "אין חיבור כרגע. החשבון לא נמחק. אפשר לנסות שוב כשהחיבור חוזר.",
    unknown: "אין חיבור כרגע, ולא ברור אם החשבון נמחק. כשהחיבור חוזר, פותחים שוב את המסך הזה.",
    error: "מחיקת החשבון לא הושלמה. החשבון לא נמחק. אפשר לנסות שוב.",
  };
  // "deleted" when the server says this session's user no longer exists, "offline" when it still does
  // (the delete did not happen), "unknown" when the server cannot be reached to tell.
  function userGone(err) {
    if (!err) return false;
    return err.code === "user_not_found" || err.status === 404 ||
      /user from sub claim in jwt does not exist|user not found|user does not exist/i.test(String(err.message || ""));
  }
  async function accountStateAfterLostAnswer() {
    try {
      var c = await getClient();
      var r = await c.auth.getUser();
      if (r && r.data && r.data.user && !r.error) return "offline";
      if (r && userGone(r.error)) return "deleted";
      return "unknown";
    } catch (e) { return "unknown"; }
  }
  async function doDeleteAccount() {
    if (S.busy) return;
    S.busy = true; S.error = ""; S.view = "delete"; paint();
    var status = "error";
    try {
      var c = await getClient();
      var r = await c.rpc("delete_my_account");
      if (!r || !r.error) status = "deleted";
      else if (/rate_limited/.test(String(r.error.message || ""))) status = "rate_limited";
      else if (isNetwork(r.error)) status = "offline";
    } catch (e) { status = "offline"; }
    // A network error does not say the call failed: the answer may be what was lost, after the server
    // deleted the account. Ask the server who we are before saying "not deleted".
    if (status === "offline") status = await accountStateAfterLostAnswer();
    if (status !== "deleted") { S.busy = false; S.error = DELETE_TEXT[status] || DELETE_TEXT.error; paint(); return; }
    try { var c2 = await getClient(); await c2.auth.signOut({ scope: "local" }); } catch (e) {}
    try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
    S.busy = false;
    dropRecoveryCode();
    S.user = null; S.profile = null; S.inClub = null; S.clubId = null; S.role = null; S.clubName = ""; S.drafts = {}; joinToken = null;
    S.accountLoaded = false; rememberMember(null);
    setChoice("offline");
    changed();
    S.view = "start";
    // showToast only queues the toast; close() renders the app, which shows it.
    if (typeof showToast === "function") showToast("החשבון נמחק. האימונים נשארים בטלפון.");
    close();
  }

  // "Delete everything" on the device also forgets the session, so the next person starts clean.
  function forget() {
    try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
    S.user = null; S.profile = null; S.inClub = null; S.clubId = null; S.role = null; S.choice = null; joinToken = null;
    S.accountLoaded = false; rememberMember(null);
    S.onboard = null; S.recoverySaved = true; cookieToken = "";
    dropRecoveryCode();
    changed();
  }

  // ---- Screens -----------------------------------------------------------------------
  // Q-38g: a rule is visible text under the field (a placeholder disappears as soon as one types), and every
  // password field has a show-password button.
  function fieldHtml(name, label, type, extra, hint) {
    var err = S.errors[name];
    var val = type === "password" ? "" : (S.drafts[name] || "");
    var id = "connect-" + name;
    var described = [hint ? id + "-hint" : "", err ? id + "-err" : ""].filter(Boolean).join(" ");
    var gap = err || hint || type === "password" ? "6" : "14";
    return '<label for="' + id + '" style="display:block; color:var(--steel); font-size:var(--fs-1); margin-bottom:6px;">' + esc(label) + "</label>" +
      '<input id="' + id + '" name="' + name + '" class="text-input" type="' + type + '" value="' + esc(val) + '" ' + (extra || "") +
      (err ? ' aria-invalid="true"' : "") + (described ? ' aria-describedby="' + described + '"' : "") + ' style="margin-bottom:' + gap + 'px;" />' +
      (hint ? '<div id="' + id + '-hint" class="join-hint">' + esc(hint) + "</div>" : "") +
      (type === "password" ? '<button type="button" class="link-btn link-btn--tap pw-toggle" data-connect="toggle-pw" data-for="' + id + '" aria-controls="' + id + '" aria-pressed="false">הצגת הסיסמה</button>' : "") +
      (err ? '<div id="' + id + '-err" role="alert" style="color:var(--red-text); font-size:var(--fs-1); margin-bottom:14px;">' + esc(err) + "</div>" : (type === "password" || hint ? '<div style="height:8px;"></div>' : ""));
  }
  function errorHtml() { return S.error ? '<div role="alert" class="settings-warn">⚠️<span>' + esc(S.error) + "</span></div>" : ""; }
  // Q-37: the join screens are for older members: one large field, large error text.
  function bigErrorHtml() { return S.error ? '<div role="alert" class="join-err" id="connect-join-error">' + esc(S.error) + "</div>" : ""; }
  function codeFieldHtml(label, name) {
    name = name || "link";
    var err = S.errors[name];
    return '<label for="connect-' + name + '" class="join-field-label">' + esc(label) + "</label>" +
      '<input id="connect-' + name + '" name="' + name + '" class="text-input join-field" type="text" dir="ltr" value="' + esc(S.drafts[name] || "") + '"' +
      ' autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="ABCD 2345"' +
      (err ? ' aria-invalid="true" aria-describedby="connect-' + name + '-err"' : "") + " />" +
      (err ? '<div id="connect-' + name + '-err" role="alert" class="join-err">' + esc(err) + "</div>" : "");
  }
  function newPasswordFields() {
    // The rule is in the label, not a placeholder: at 17px a placeholder this long is cut off on a phone.
    return fieldHtml("password", "סיסמה חדשה", "password", 'autocomplete="new-password" dir="ltr" maxlength="72"', PASSWORD_RULE) +
      fieldHtml("passwordConfirm", "הסיסמה החדשה שוב", "password", 'autocomplete="new-password" dir="ltr" maxlength="72"');
  }
  function forgotLink() { return '<div style="text-align:center;"><button type="button" class="link-btn link-btn--tap join-forgot" data-connect="go-forgot">שכחתי סיסמה</button></div>'; }
  function hhmm(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }); }
  function codeGroups(code) { return code.slice(0, 4) + " " + code.slice(4); }
  // Q-70 (4): the card is the username and the code together; either alone recovers nothing.
  function recoveryCardHtml() {
    var u = currentUsername();
    return '<div class="recovery-card" id="connectRecoveryCard">' +
      (u ? '<div class="recovery-card-label">שם המשתמש</div><div class="recovery-card-value" dir="ltr" id="connectCardUser">' + esc(u) + "</div>" : "") +
      '<div class="recovery-card-label">קוד השחזור</div><div class="recovery-card-value" dir="ltr" id="connectRecoveryCode">' + esc(S.code) + "</div></div>";
  }
  var PIC = {
    share: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>',
    add: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
    dots: '<svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    icon: '<img src="./icon-192.png" alt="" width="36" height="36" />',
  };
  // Q-42: which browser is this? An in-app browser (WhatsApp, Instagram, Facebook) cannot install at all;
  // iOS 26 Safari keeps Share behind ⋯; Samsung Internet has its own menu; Chrome-like browsers that fired
  // beforeinstallprompt get one install button.
  // Q-52: one install-help component for every banner and the join screen (window.haimuniaInstall below). Adds
  // Telegram, iOS Chrome/Firefox/Edge (they can add to the home screen from iOS 16.4; before that only Safari).
  function iosVersion(ua) { var m = ua.match(/OS (\d+)_(\d+)/); return m ? Number(m[1]) + Number(m[2]) / 100 : 0; }
  function browserKind() {
    var ua = String((navigator && navigator.userAgent) || "");
    if (/WhatsApp|Instagram|FBAN|FBAV|FB_IAB|Telegram|Line\/|MicroMessenger/i.test(ua)) return "inapp";
    if (onIOS()) {
      var v = iosVersion(ua);
      if (/CriOS|FxiOS|EdgiOS/i.test(ua)) return v >= 16.04 ? "ios-other" : "ios-old-other";
      return v >= 26 ? "ios26" : "ios";
    }
    if (/SamsungBrowser/i.test(ua)) return "samsung";
    if (/Android/i.test(ua)) return "android";
    return "other";
  }
  function canPromptInstall() { try { return typeof deferredInstallPrompt !== "undefined" && !!deferredInstallPrompt; } catch (e) { return false; } } // eslint-disable-line no-undef
  function stepsHtml(ios) {
    var kind = browserKind();
    if (kind === "ios-old-other") {
      return '<div class="join-err" id="connectInAppWarning" role="note">בגרסה הזו של iOS אפשר להתקין רק מ-Safari. מעתיקים את הקישור ופותחים אותו ב-Safari.</div>';
    }
    if (kind === "inapp") {
      // On Android an intent:// link opens the same page in Chrome in one tap.
      var android = /Android/i.test(String((navigator && navigator.userAgent) || ""));
      var here = String(location.host + location.pathname + location.search + location.hash);
      var escape = android ? '<a class="save-btn" id="connectOpenInChrome" style="display:flex; max-width:none; margin-bottom:10px; text-decoration:none;" href="intent://' + esc(here) + '#Intent;scheme=https;package=com.android.chrome;end">פתיחה ב-Chrome</a>' : "";
      return '<div class="join-err" id="connectInAppWarning" role="note">הדפדפן של WhatsApp, Instagram, Facebook או Telegram לא יכול להתקין אפליקציות. פותחים את הקישור ב-Safari או ב-Chrome:</div>' + escape +
        '<ol class="join-steps" id="connectInstallSteps">' +
        '<li class="join-step"><span class="join-step-pic">' + PIC.dots + '</span><span><span class="join-step-num">1. לוחצים על ⋯ או על התפריט</span><br>בפינה של המסך.</span></li>' +
        '<li class="join-step"><span class="join-step-pic">' + PIC.share + '</span><span><span class="join-step-num">2. בוחרים "פתיחה בדפדפן"</span><br>או "פתיחה ב-Safari" / "פתיחה ב-Chrome".</span></li>' +
        '<li class="join-step"><span class="join-step-pic">' + PIC.icon + '</span><span><span class="join-step-num">3. שם ממשיכים להתקנה</span><br>המסך הזה יופיע שוב עם השלבים.</span></li></ol>';
    }
    var steps = kind === "ios-other"
      ? [[PIC.share, "לוחצים על כפתור השיתוף", "בשורת הכתובת או בתפריט של הדפדפן."],
         [PIC.add, "בוחרים \"הוספה למסך הבית\"", "אם לא רואים, גוללים מעט למטה ברשימה."],
         [PIC.icon, "לוחצים \"הוספה\"", "האייקון של האימוניה יופיע במסך הבית."]]
      : kind === "ios26"
      ? [[PIC.dots, "לוחצים על ⋯ (שלוש הנקודות)", "בסרגל של Safari, ואז על \"שיתוף\"."],
         [PIC.add, "בוחרים \"הוספה למסך הבית\"", "אם לא רואים, גוללים מעט למטה ברשימה."],
         [PIC.icon, "לוחצים \"הוספה\"", "האייקון של האימוניה יופיע במסך הבית."]]
      : kind === "samsung"
      ? [[PIC.dots, "לוחצים על התפריט ☰", "בסרגל התחתון של הדפדפן."],
         [PIC.add, "בוחרים \"הוספת דף ל\"", "ואז \"מסך הבית\"."],
         [PIC.icon, "מאשרים", "האייקון של האימוניה יופיע במסך הבית."]]
      : ios
      ? [[PIC.share, "לוחצים על כפתור השיתוף", "בסרגל של Safari, בתחתית המסך."],
         [PIC.add, "בוחרים \"הוספה למסך הבית\"", "אם לא רואים, גוללים מעט למטה ברשימה."],
         [PIC.icon, "לוחצים \"הוספה\"", "האייקון של האימוניה יופיע במסך הבית."]]
      : [[PIC.dots, "לוחצים על שלוש הנקודות", "בפינה של הדפדפן, למעלה."],
         [PIC.add, "בוחרים \"התקנת אפליקציה\"", "או \"הוספה למסך הבית\"."],
         [PIC.icon, "מאשרים את ההתקנה", "האייקון של האימוניה יופיע במסך הבית."]];
    return '<ol class="join-steps" id="connectInstallSteps">' + steps.map(function (st, i) {
      return '<li class="join-step"><span class="join-step-pic">' + st[0] + "</span><span><span class=\"join-step-num\">" + (i + 1) + ". " + esc(st[1]) + "</span><br>" + esc(st[2]) + "</span></li>";
    }).join("") + "</ol>";
  }
  function btn(label, attrs, cls) { return '<button type="button" class="' + (cls || "save-btn") + '" ' + attrs + (cls ? "" : ' style="max-width:none; margin-bottom:10px;"') + ">" + esc(label) + "</button>"; }
  function submitBtn(label) { return '<button type="submit" class="save-btn" style="max-width:none; margin-bottom:10px;"' + (S.busy ? " disabled" : "") + ">" + esc(S.busy ? "רגע…" : label) + "</button>"; }
  function linkBtn(label, attrs) { return '<button type="button" class="link-btn link-btn--tap" ' + attrs + ">" + esc(label) + "</button>"; }
  function head(title, sub) {
    return '<div style="text-align:center; margin-bottom:16px;"><div style="font-weight:800; font-size:var(--fs-4); margin-bottom:4px;">' + esc(title) + "</div>" +
      (sub ? '<div style="color:var(--steel); font-size:var(--fs-2);">' + esc(sub) + "</div>" : "") + "</div>";
  }

  function viewHtml() {
    var v = S.view || "start";
    if (v === "start" || v === "choice") {
      // Q-70 screen 2: three choices, one of them filled.
      return head("האימוניה", "יומן האימונים שלכם. נשמר בטלפון, גם בלי חיבור.") +
        (joinToken ? '<div class="join-lead" id="connectCodeReady">קוד המועדון כבר כאן.</div>' : "") +
        btn("הצטרפות למועדון", 'data-connect="go-join-name"') +
        '<div style="text-align:center; margin-bottom:10px;">' + btn("כבר יש לי חשבון", 'data-connect="go-login"', "chip-btn") + "</div>" +
        '<div style="text-align:center;">' + linkBtn("המשך בלי מועדון", 'data-connect="offline"') + "</div>" +
        // The welcome sheet's note, kept on the first screen: usage is counted, and where to turn it off.
        '<p id="connectUsageNote" class="welcome-usage-note">האפליקציה סופרת שימוש בלי שם ובלי פרטים מהאימונים. ' +
        '<button type="button" class="link-btn link-btn--tap" data-action="open-usage-setting">אפשר לכבות בהגדרות</button></p>';
    }
    if (v === "join-name") {
      if (S.busy) return head("מצטרפים למועדון…", "פותחים חשבון ומצטרפים. רגע אחד.");
      // Q-70 screen 3: the one typed field. The code is already here (link or cookie), or one paste away.
      return head("איך קוראים לך?", "השם שחברי המועדון יראו. אפשר בעברית.") + bigErrorHtml() +
        '<form id="connectForm" data-connect-form="join-name" novalidate>' +
        fieldHtml("displayName", "השם שלך", "text", 'autocomplete="name" dir="auto" maxlength="40" enterkeyhint="go"') +
        (joinToken
          ? '<div class="join-lead" id="connectCodeReady">קוד המועדון מוכן.</div>'
          : '<div class="join-paste">' + btn("הדבקת קוד המועדון", 'data-connect="paste-code" id="connectPasteCode"', "chip-btn") +
            '<div id="connectPasteNote" class="join-hint" role="status"></div></div>' + codeFieldHtml("או מקלידים את הקוד (8 תווים)", "code")) +
        submitBtn("הצטרפות") + "</form>" +
        (signedIn() ? "" : '<div style="text-align:center;">' + linkBtn("כבר יש לי חשבון", 'data-connect="go-login"') + "</div>") +
        '<div style="text-align:center;">' + linkBtn("חזרה", 'data-connect="go-start"') + "</div>";
    }
    if (v === "secure") {
      if (S.busy) return head("רגע…");
      return head("כניסה מאובטחת עם " + passkeyName(), "בפעם הבאה נכנסים במבט, בלי שם משתמש ובלי סיסמה.") + bigErrorHtml() +
        (RG.prep || (client && !regSplit(client))
          ? btn("אישור עם " + passkeyName(), 'data-connect="passkey-create"')
          : RG.failed
            ? '<div class="join-err" role="alert">לא הצלחנו להכין את ' + esc(passkeyName()) + ". בודקים את החיבור.</div>" + btn("ניסיון חוזר", 'data-connect="secure-retry"')
            : '<div class="join-lead" id="connectSecurePrep" role="status">מכינים…</div>') +
        '<div style="text-align:center;">' + linkBtn("לא עכשיו", 'data-connect="secure-skip"') + "</div>";
    }
    if (v === "card") {
      // Q-70: the recovery card in the flow: shown at once when Face ID is not on, and after every recovery.
      return head("כרטיס השחזור שלך", "איתו נכנסים לחשבון בטלפון חדש, גם בלי " + passkeyName() + ". שומרים אותו כתמונה או שולחים לעצמכם.") + bigErrorHtml() +
        (S.code
          ? recoveryCardHtml() + btn(S.recoverySaved ? "נשמר. לשמור שוב" : "שמירה כתמונה או שליחה", 'data-connect="share-code"') +
            '<div style="text-align:center; margin-bottom:10px;">' + btn(S.copied ? "הועתק" : "העתקה", 'data-connect="copy-code"', "chip-btn") + "</div>"
          : '<div class="join-err" role="alert">לא הצלחנו ליצור קוד שחזור. בודקים את החיבור.</div>' + btn("ניסיון חוזר", 'data-connect="card-retry"')) +
        (S.secureFrom !== "code" && canRegister() && S.error ? '<div style="text-align:center;">' + linkBtn("ניסיון חוזר עם " + passkeyName(), 'data-connect="go-secure"') + "</div>" : "") +
        '<div style="text-align:center;">' + btn("המשך", 'data-connect="card-done"', "btn-secondary card-done-btn") + "</div>";
    }
    if (v === "recover-card") {
      if (S.busy) return head("רגע…");
      return head("כניסה עם כרטיס השחזור", "שם המשתמש וקוד השחזור, כמו שהם בכרטיס.") + bigErrorHtml() +
        '<form id="connectForm" data-connect-form="recover-card" novalidate>' +
        fieldHtml("username", "שם המשתמש", "text", 'autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr" maxlength="24" placeholder="haimunia_abc234"') +
        fieldHtml("recoveryCode", "קוד שחזור (16 תווים)", "text", 'autocomplete="off" autocapitalize="characters" spellcheck="false" dir="ltr" maxlength="24" placeholder="XXXX-XXXX-XXXX-XXXX"') +
        submitBtn("כניסה") + "</form>" +
        '<div style="text-align:center;">' + linkBtn("חזרה", 'data-connect="go-login"') + "</div>";
    }
    if (v === "install") {
      var jc = isCode(joinToken) ? joinToken : "";
      var ios = onIOS();
      return '<div class="join-lead" id="connectInviteLead">הוזמנתם למועדון האימוניה. מתקינים את האפליקציה במסך הבית ופותחים אותה משם: הקוד יחכה שם. אם לא, מדביקים אותו:</div>' +
        '<div class="join-code-label">קוד ההצטרפות שלכם</div>' +
        '<div class="join-code-big" dir="ltr" id="connectJoinCode" aria-label="' + esc(jc.split("").join(" ")) + '">' + esc(codeGroups(jc)) + "</div>" +
        '<div style="text-align:center; margin-bottom:16px;">' + btn(S.copied ? "הקוד הועתק" : "העתקת הקוד", 'data-connect="copy-join-code"', "chip-btn") + "</div>" +
        (canPromptInstall() && browserKind() !== "inapp"
          ? btn("התקנה", 'data-connect="install-prompt"')
          : '<div class="join-field-label">איך מתקינים</div>' + stepsHtml(ios)) +
        '<div class="join-after" id="connectInstallAfter">אחרי ההתקנה: פותחים את האימוניה מהאייקון במסך הבית.</div>' +
        // An iPhone's home-screen app has its own storage, so joining in Safari would leave the app signed out.
        // Q-42: on Android too the installed app is where the member should be; only a computer may go on here.
        (ios || /Android/i.test(String(navigator.userAgent || "")) ? "" : '<div style="text-align:center;">' + linkBtn("להמשיך כאן בדפדפן", 'data-connect="install-skip"') + "</div>") +
        // Q-70: a member who does not install can still log, here, now (the log stays in this browser).
        '<div style="text-align:center;">' + linkBtn("בינתיים רק לרשום אימון כאן", 'data-connect="install-later"') + "</div>";
    }
    if (v === "login") {
      return head("כניסה לחשבון") + errorHtml() +
        (passkeyBtn() ? passkeyBtn() + '<div class="join-lead" style="margin-bottom:8px;">או עם שם משתמש וסיסמה:</div>' : "") +
        '<form id="connectForm" data-connect-form="login" novalidate>' +
        fieldHtml("username", "שם לכניסה", "text", 'autocomplete="username webauthn" autocapitalize="none" spellcheck="false" dir="ltr" maxlength="24"') +
        fieldHtml("password", "סיסמה", "password", 'autocomplete="current-password" dir="ltr" maxlength="72"') +
        submitBtn("כניסה") + "</form>" +
        '<div style="text-align:center;">' + linkBtn("יש לי כרטיס שחזור", 'data-connect="go-recover-card"') + "</div>" + forgotLink() +
        '<div style="text-align:center;">' + linkBtn("חזרה", 'data-connect="go-start"') + "</div>";
    }
    if (v === "forgot") {
      if (S.busy) return head("רגע…");
      return head("שכחתי סיסמה") + bigErrorHtml() +
        passkeyBtn() +
        '<div class="join-lead">' + (passkeyBtn() ? "או: " : "") + "שם המשתמש, קוד השחזור ששמרתם בהרשמה, וסיסמה חדשה.</div>" +
        '<form id="connectForm" data-connect-form="recover" novalidate>' +
        fieldHtml("username", "שם משתמש", "text", 'autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr" maxlength="24"') +
        fieldHtml("recoveryCode", "קוד שחזור (16 תווים)", "text", 'autocomplete="off" autocapitalize="characters" spellcheck="false" dir="ltr" maxlength="24" placeholder="XXXX-XXXX-XXXX-XXXX"') +
        newPasswordFields() + submitBtn("שמירה וכניסה") + "</form>" +
        '<div class="join-after" id="connectNewAccountNote">אין ' + passkeyName() + ' ואין קוד שחזור? פותחים חשבון חדש עם קוד ההצטרפות של המועדון: האימונים בטלפון נשארים כמו שהם, והחשבון הישן נמחק לבד אחרי שנה בלי שימוש.</div>' +
        '<div style="text-align:center; margin-bottom:10px;">' + btn("פתיחת חשבון חדש", 'data-connect="new-account"', "chip-btn") + "</div>" +
        '<div style="text-align:center;">' + linkBtn("חזרה", 'data-connect="go-login"') + "</div>";
    }
    if (v === "restore-offer") {
      // Q-70 screen 4. Never blocks: אין לי goes on, and the transfer stays in Settings (העברת אימונים).
      return head("יש לך אימונים קודמים?", "מהאפליקציה הישנה או מטלפון אחר. מעבירים עם קוד ההעברה (21 תווים), או מקובץ גיבוי.") +
        btn("העברת אימונים", 'data-connect="restore-transfer"') +
        '<div style="text-align:center; margin-bottom:10px;">' + btn("שחזור מקובץ גיבוי", 'data-connect="restore-file"', "chip-btn") + "</div>" +
        '<div style="text-align:center;">' + linkBtn("אין לי", 'data-connect="restore-skip"') + "</div>";
    }
    if (v === "code") {
      if (S.busy) return head("רגע, מכינים קוד שחזור…");
      if (!S.code) return head("קוד שחזור") + errorHtml() + btn("ניסיון חוזר", 'data-connect="retry-code"') + '<div style="text-align:center;">' + linkBtn("להמשיך בלי קוד", 'data-connect="after-code"') + "</div>";
      return head("קוד השחזור שלכם", "שומרים אותו במקום בטוח: בעזרתו מחליפים סיסמה שנשכחה. אפשר לראות אותו שוב במסך המועדון כל עוד מחוברים בטלפון הזה.") +
        '<div dir="ltr" id="connectRecoveryCode" style="text-align:center; font-family:ui-monospace,monospace; font-weight:800; font-size:var(--fs-5); letter-spacing:1px; padding:14px 8px; border:1px solid var(--border); border-radius:12px; background:var(--surface2); margin-bottom:12px; user-select:all;">' + esc(S.code) + "</div>" +
        btn("שמירה כתמונה או שליחה", 'data-connect="share-code"') +
        '<div style="text-align:center; margin-bottom:12px;">' + btn(S.copied ? "הועתק" : "העתקה", 'data-connect="copy-code"', "chip-btn") + "</div>" +
        '<label class="flex items-center gap-8" style="font-size:var(--fs-2); margin-bottom:14px; min-height:44px;"><input type="checkbox" id="connectSaved" data-connect-saved' + (S.saved ? " checked" : "") + " /> שמרתי את הקוד</label>" +
        '<button type="button" class="save-btn" data-connect="after-code" style="max-width:none;"' + (S.saved ? "" : " disabled") + ">המשך</button>";
    }
    if (v === "code-view") {
      return head("כרטיס השחזור שלכם", "איתו נכנסים לחשבון בטלפון חדש. שמור בטלפון הזה כל עוד מחוברים.") +
        (S.code
          ? recoveryCardHtml() +
            btn("שמירה כתמונה או שליחה", 'data-connect="share-code"') +
            '<div style="text-align:center; margin-bottom:12px;">' + btn(S.copied ? "הועתק" : "העתקה", 'data-connect="copy-code"', "chip-btn") + "</div>" +
            (S.recoverySaved ? "" : '<div style="text-align:center;">' + linkBtn("כבר שמרתי את הכרטיס", 'data-connect="card-saved"') + "</div>")
          : '<div class="join-lead">הקוד לא שמור בטלפון הזה. אפשר ליצור קוד חדש; הקודם יפסיק לעבוד.</div>') +
        '<div style="text-align:center;">' + linkBtn(S.code ? "קוד חדש במקומו" : "יצירת קוד חדש", 'data-connect="retry-code"') + "</div>" +
        '<div style="text-align:center;">' + linkBtn("חזרה", 'data-connect="go-status"') + "</div>";
    }
    if (v === "join") {
      if (S.busy) return head("מצטרפים למועדון…");
      return head("הצטרפות למועדון", joinToken ? "הקוד מוכן." : "מקלידים את קוד ההצטרפות, או מדביקים את הקישור. הקוד נמצא בקבוצת המועדון, או ב-QR שבמועדון.") + bigErrorHtml() +
        (joinToken
          ? btn("הצטרפות", 'data-connect="join-now"')
          : '<form id="connectForm" data-connect-form="join" novalidate>' + codeFieldHtml("קוד הצטרפות (8 תווים)") + submitBtn("הצטרפות") + "</form>") +
        '<div style="text-align:center;">' + linkBtn("אחר כך", 'data-connect="close"') + "</div>";
    }
    if (v === "delete") {
      if (S.busy) return head("מוחקים את החשבון…");
      return head("למחוק את החשבון?") + errorHtml() +
        '<div class="settings-block" style="margin-bottom:12px; font-size:var(--fs-2); line-height:1.6;">' +
        '<div style="font-weight:700; margin-bottom:4px;">מה יימחק מהשרת</div>' +
        '<div id="connectDeleteWhat" style="color:var(--steel);">שם המשתמש והחשבון, השם והאימוג׳י במועדון, החברות במועדון, כל האימונים ששיתפתם במועדון, הריאקציות שנתתם, ההתראות וההרשמה להתראות בטלפון.</div>' +
        '<div style="font-weight:700; margin:10px 0 4px;">מה נשאר</div>' +
        '<div id="connectDeleteKeep" style="color:var(--steel);">יומן האימונים בטלפון הזה נשאר כמו שהוא, וממשיכים להשתמש באפליקציה בלי חיבור.</div>' +
        '<div id="connectDeleteFinal" style="font-weight:700; margin-top:10px; color:var(--red-text);">אי אפשר לבטל את המחיקה. גם קוד השחזור לא יחזיר את החשבון.</div>' +
        "</div>" +
        '<div class="chip-row" style="margin-top:0;">' +
        btn("ביטול", 'data-connect="go-status"', "chip-btn") +
        btn("מחיקה לצמיתות", 'data-connect="delete-account"', "chip-btn primary danger") +
        "</div>";
    }
    if (v === "profile") {
      var dn = S.drafts.displayName != null ? S.drafts.displayName : ((S.profile && S.profile.display_name) || (typeof userName === "string" ? userName : ""));
      var em = S.drafts.emoji != null ? S.drafts.emoji : ((S.profile && S.profile.emoji) || "💪");
      S.drafts.displayName = dn; S.drafts.emoji = em;
      return head("השם שרואים במועדון", "זה השם והאימוג׳י שחברי המועדון יראו. אפשר שם מלא, בעברית או באנגלית.") + errorHtml() +
        '<form id="connectForm" data-connect-form="profile" novalidate>' +
        fieldHtml("displayName", "שם", "text", 'autocomplete="off" dir="auto" maxlength="40"') +
        fieldHtml("emoji", "אימוג׳י", "text", 'autocomplete="off" maxlength="16"') +
        submitBtn("שמירה") + "</form>" +
        (S.profile && S.profile.display_name ? '<div style="text-align:center;">' + linkBtn("ביטול", 'data-connect="go-status"') + "</div>" : "");
    }
    // status
    // Q-38b: a device that chose to connect and has no session says so, with the two ways back.
    if (S.choice === "connected" && !signedIn()) {
      return head("לא מחוברים") +
        '<div class="join-lead" id="connectSignedOut">החשבון לא מחובר בטלפון הזה. האימונים שלכם שמורים בטלפון. נכנסים שוב עם שם המשתמש והסיסמה.</div>' +
        passkeyBtn() +
        btn(passkeyBtn() ? "כניסה עם סיסמה" : "כניסה", 'data-connect="go-login"') + forgotLink();
    }
    var name = memberName();
    var uname = signedIn() && S.user.email ? String(S.user.email).split("@")[0] : "";
    return head(S.user ? "מחוברים" + (name ? " כ" + name : "") : "לא מחוברים") +
      (uname ? '<div class="settings-block" style="margin-bottom:12px;"><div style="font-size:var(--fs-2);">שם המשתמש לכניסה: <strong dir="ltr" id="connectUsername">' + esc(uname) + "</strong></div>" +
        '<div style="color:var(--steel); font-size:var(--fs-1); margin-top:4px;">רק אתם רואים אותו. בעזרתו ובסיסמה נכנסים בטלפון חדש.</div></div>' : "") +
      '<div class="settings-block" style="margin-bottom:12px;"><div style="font-size:var(--fs-2); font-weight:700;">' + (S.inClub ? "חברים במועדון" : "עדיין לא במועדון") + "</div>" +
      '<div style="color:var(--steel); font-size:var(--fs-1); margin-top:4px;">האימונים והמשקלים שלכם נשארים בטלפון הזה. למועדון נשלחים רק אימונים שבחרתם לשתף.</div></div>' +
      (S.inClub === false ? btn("הצטרפות למועדון", 'data-connect="go-join"') : "") +
      (S.inClub ? '<div style="text-align:center;">' + linkBtn("שינוי השם והאימוג׳י במועדון", 'data-connect="go-profile"') + "</div>" : "") +
      (signedIn() && passkeyReady() && (RG.prep || (client && !regSplit(client) && client.auth.registerPasskey))
        ? '<div style="text-align:center;">' + linkBtn("הפעלת כניסה עם " + passkeyName() + "", 'data-connect="passkey-register-status"') + "</div>"
        : (signedIn() && passkeyReady() && client && regSplit(client) ? (setTimeout(prepareRegistration, 0), "") : "")) +
      (signedIn() ? '<div style="text-align:center;">' + linkBtn("כרטיס השחזור שלי", 'data-connect="go-code-view"') + "</div>" : "") +
      '<div style="text-align:center;">' + linkBtn("התנתקות", 'data-connect="signout"') + "</div>" +
      (signedIn() ? '<div style="text-align:center; margin-top:14px;">' + btn("מחיקת החשבון", 'data-connect="go-delete"', "chip-btn danger") + "</div>" : "");
  }

  var TITLES = { start: "ברוכים הבאים", choice: "ברוכים הבאים", "join-name": "הצטרפות למועדון", secure: "כניסה מאובטחת", card: "כרטיס שחזור", "recover-card": "כרטיס שחזור",
    login: "כניסה", code: "קוד שחזור", "code-view": "כרטיס שחזור", join: "הצטרפות למועדון", install: "הצטרפות למועדון", forgot: "שכחתי סיסמה",
    "restore-offer": "אימונים קודמים", profile: "פרופיל במועדון", status: "המועדון", delete: "מחיקת החשבון" };
  function paint() {
    var body = el("connectBody");
    if (!body) return;
    var hadFocus = document.activeElement && body.contains(document.activeElement) ? document.activeElement.id : "";
    body.innerHTML = viewHtml();
    var t = el("connectTitle");
    if (t) t.textContent = TITLES[S.view || "start"] || "חיבור";
    var x = el("connectCloseBtn");
    // Q-54: the close button is always there (a sheet a keyboard or screen-reader user cannot leave is a trap); the
    // first run can be reopened from רישום and from the מועדון tab.
    if (x) x.style.display = "";
    var f = hadFocus && el(hadFocus);
    if (!f) f = body.querySelector("input:not([type=checkbox]), button.save-btn:not([disabled])");
    // The delete confirm opens on its safe choice.
    if (!f && S.view === "delete") f = body.querySelector('[data-connect="go-status"]');
    // A screen with no field (the install steps): its first button, so the keyboard starts in the dialog.
    if (!f) f = body.querySelector("button:not([disabled])");
    if (f && !S.busy) { try { f.focus(); } catch (e) {} }
  }

  // ---- Open and close ---------------------------------------------------------------
  function open(view, firstRun) {
    var o = el("connectOverlay");
    if (!o) return;
    S.firstRun = !!firstRun; S.error = ""; S.errors = {};
    S.view = view || nextView();
    opener = document.activeElement;
    document.body.style.overflow = "hidden";
    o.classList.add("open");
    paint();
    // A device that is already connected shows fresh state, quietly.
    if (S.choice === "connected" && !view) refresh();
  }
  function close() {
    var o = el("connectOverlay");
    if (!o) return;
    o.classList.remove("open");
    if (typeof releaseScrollLockIfLastDialog === "function") releaseScrollLockIfLastDialog(); else document.body.style.overflow = "";
    S.firstRun = false; S.drafts = {}; S.code = ""; S.saved = false;
    if (opener && typeof opener.focus === "function") { try { opener.focus(); } catch (e) {} }
    opener = null;
    if (typeof render === "function") render();
  }
  async function refresh() {
    try { await loadAccount(); S.offline = false; } catch (e) { S.offline = true; return; }
    if (isOpen() && ["status", "join", "profile"].indexOf(S.view) >= 0 && !S.busy) { S.view = nextView(); paint(); }
  }

  // ---- Events ----------------------------------------------------------------------
  function onClick(e) {
    var t = e.target.closest && e.target.closest("[data-connect]");
    if (!t) return;
    var a = t.getAttribute("data-connect");
    S.error = ""; S.errors = {};
    if (a === "go-join-name") { S.view = "join-name"; paint(); }
    else if (a === "go-login") { S.view = "login"; paint(); }
    else if (a === "go-start" || a === "go-choice") { S.view = "start"; paint(); }
    else if (a === "go-recover-card") { S.drafts = {}; S.view = "recover-card"; paint(); }
    else if (a === "paste-code") { pasteCode(); }
    else if (a === "passkey-create") { doPasskeyCreate(secureDone); }
    else if (a === "secure-retry") { prepareRegistration(); }
    else if (a === "secure-skip") { if (S.secureFrom === "code") afterCodeScreen(); else { S.view = "card"; paint(); } }
    else if (a === "go-secure") { goSecure(S.secureFrom || "onboard"); }
    else if (a === "card-retry") { issueCodeQuiet().then(function () { paint(); }); }
    else if (a === "card-saved") { markRecoverySaved(); paint(); }
    else if (a === "card-done") { if (S.onboard) goMigrate(); else { S.code = ""; S.view = nextView(); paint(); } }
    else if (a === "install-later") { close(); }
    else if (a === "go-join") { S.view = "join"; paint(); }
    else if (a === "go-forgot") { S.drafts = {}; S.view = "forgot"; paint(); }
    else if (a === "go-code-view") { if (signedIn()) readRecoveryCode().then(function (c) { S.code = c; S.copied = false; S.view = "code-view"; paint(); }); }
    else if (a === "share-code") { shareRecoveryCode(); }
    else if (a === "toggle-pw") {
      var inp = el(t.getAttribute("data-for") || "");
      if (inp) {
        var show = inp.type === "password";
        inp.type = show ? "text" : "password";
        t.setAttribute("aria-pressed", show ? "true" : "false");
        t.textContent = show ? "הסתרת הסיסמה" : "הצגת הסיסמה";
      }
    }
    else if (a === "passkey-signin") { doPasskeySignIn(); }
    else if (a === "install-prompt") { if (typeof installApp === "function") installApp(); } // eslint-disable-line no-undef
    else if (a === "restore-transfer" || a === "restore-file" || a === "restore-skip") {
      try { dbSetSetting(RESTORE_OFFERED_KEY, true).catch(function () {}); } catch (err) {}
      if (a === "restore-skip") { track("migration_skipped"); if (S.onboard || S.firstRun) finishOnboarding(); else { S.view = nextView(); paint(); } }
      else {
        track("migration_started");
        if (S.onboard || S.firstRun) finishOnboarding(); else close();
        if (a === "restore-transfer" && window.haimuniaTransfer) window.haimuniaTransfer.open("take");
        if (a === "restore-file" && typeof triggerImport === "function") triggerImport(); // eslint-disable-line no-undef
      }
    }
    else if (a === "passkey-register-status") { registerFromStatus(); }
    // Q-38d: the last resort. A new account with the club's join code; the old one is never touched here.
    else if (a === "new-account") { S.drafts = {}; S.errors = {}; S.view = "join-name"; paint(); }
    else if (a === "go-profile") { if (S.inClub) { S.drafts = {}; S.view = "profile"; paint(); } }
    else if (a === "copy-join-code") {
      var doneJ = function (ok) { S.copied = !!ok; paint(); };
      try { navigator.clipboard.writeText(isCode(joinToken) ? joinToken : "").then(function () { doneJ(true); }, function () { doneJ(false); }); } catch (err) { doneJ(false); }
    }
    else if (a === "install-skip") {
      if (signedIn() && S.inClub === false) joinWithToken(joinToken);
      else { S.view = signedIn() ? nextView() : "join-name"; paint(); }
    }
    else if (a === "go-delete") { if (signedIn()) { S.view = "delete"; paint(); } }
    else if (a === "go-status") { S.view = nextView(); paint(); }
    else if (a === "delete-account") { doDeleteAccount(); }
    // Q-70: on the first run, going on without the club still gets screen 4 (an empty log only).
    else if (a === "offline") { setChoice("offline"); if (S.firstRun) goMigrate(); else close(); }
    else if (a === "close") { close(); }
    else if (a === "copy-code") {
      var done = function (ok) { S.copied = !!ok; paint(); };
      try { navigator.clipboard.writeText(cardText(currentUsername(), S.code)).then(function () { markRecoverySaved(); done(true); }, function () { done(false); }); } catch (err) { done(false); }
    }
    else if (a === "retry-code") { issueCode(); }
    else if (a === "after-code") {
      // Q-38c: right after the recovery code, one button for Face ID (once per session; the password stays).
      markRecoverySaved();
      if (canRegister() && !S.passkeyOffered) { S.passkeyOffered = true; S.saved = false; goSecure("code"); }
      else afterCodeScreen();
    }
    else if (a === "join-now") { joinWithToken(joinToken); }
    else if (a === "signout") { doSignOut(); }
  }
  function onSubmit(e) {
    var f = e.target.closest && e.target.closest("[data-connect-form]");
    if (!f) return;
    e.preventDefault();
    if (S.busy) return;
    var k = f.getAttribute("data-connect-form");
    if (k === "join-name") doJoinName(f);
    else if (k === "recover-card") doRecoverCard(f);
    else if (k === "login") doLogin(f);
    else if (k === "join") doJoinForm(f);
    else if (k === "recover") doRecover(f);
    else if (k === "profile") doProfile(f);
  }
  function onChange(e) {
    if (e.target && e.target.hasAttribute && e.target.hasAttribute("data-connect-saved")) {
      S.saved = !!e.target.checked;
      var b = el("connectBody").querySelector('[data-connect="after-code"]');
      if (b) b.disabled = !S.saved;
    }
  }

  function wire() {
    takeTokenFromAddress();
    cookieToken = readInviteCookie();
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    document.addEventListener("change", onChange);
  }

  // True from the moment the link is read (init's first, synchronous step): app.js then leaves the welcome
  // sheet closed, so it does not cover the code. The name is asked in the installed app, where it is kept.
  function opensInstall() { return !!(joinToken && enabled() && isCode(joinToken) && !installed()); }

  // First-run: the member has just told us their name (or skipped). Ask once.
  // Q-70: app.js calls this on a fresh device instead of the welcome sheet; the code from a link or the cookie
  // goes straight to the name.
  async function openFirstRun() {
    if (!enabled()) return false;
    var existing = null;
    try { existing = await dbGetSetting(CHOICE_KEY); } catch (e) {}
    if (existing || isOpen()) return false;
    if (!joinToken && cookieToken) joinToken = cookieToken;
    open(joinToken ? "join-name" : "start", true);
    return true;
  }
  // First launch of the installed app: did the code Safari left arrive? One anonymous report, once per device.
  async function probeHandoff(found) {
    if (!installed()) return;
    try { if (await dbGetSetting(HANDOFF_PROBED_KEY)) return; await dbSetSetting(HANDOFF_PROBED_KEY, true); } catch (e) { return; }
    track("standalone_first_launch");
    track(found ? "invite_handoff_success" : "invite_handoff_failed");
    var v = iosVersion(String((navigator && navigator.userAgent) || ""));
    try {
      if (window.HaimuniaErrors && typeof window.HaimuniaErrors.reportProbe === "function") {
        window.HaimuniaErrors.reportProbe("HandoffProbe", "add", "c" + (found ? 1 : 0) + " ios" + (v ? v.toFixed(2) : "-") + " " + browserKind());
      }
    } catch (e) {}
  }
  // An account made here whose Face ID or card step was interrupted: back to it.
  function resumeOnboarding() {
    if (!signedIn() || !S.onboard) return false;
    if (S.onboard === "secure") { S.firstRun = true; open("secure", true); readRecoveryCode().then(function (c) { S.code = c; goSecure("onboard"); }); return true; }
    if (typeof hasAnyMemberData === "function" && hasAnyMemberData()) { setOnboard(null); return false; } // eslint-disable-line no-undef
    open("restore-offer", true); return true;
  }
  // Q-79: when init has run its course, the join prompts can decide (a club-less device shows the card then, if it
  // had no answer at first paint). Last, and only if the answer changed, so nothing in the first-run order does.
  async function init() {
    var before = membership();
    // The hint is read beside the first-run flow, never in front of it: nothing in that order may wait on it. A
    // device with no stored session needs no hint ("not" already), so a first launch does no extra read.
    var session = null;
    try { session = localStorage.getItem(AUTH_STORAGE_KEY); } catch (e) { session = null; }
    if (session) dbGetSetting(MEMBER_KEY).then(function (h) {
      if (S.memberHint !== undefined && S.memberHint !== null) return; // the account already answered
      var was = membership();
      S.memberHint = typeof h === "boolean" ? h : null;
      if (membership() !== was) changed();
    }, function () { /* no hint */ });
    try { await initFlow(); } finally { S.initDone = true; if (membership() !== before) changed(); }
  }
  async function initFlow() {
    wire();
    var c = null;
    try { c = await dbGetSetting(CHOICE_KEY); } catch (e) {}
    S.choice = c || null;
    var ob = null, saved = true, has = false;
    try { ob = (await dbGetSetting(ONBOARD_KEY)) || null; } catch (e) { ob = null; }
    // An account from before 3.23.0 went through the code screen ("שמרתי את הקוד"): saved unless told otherwise.
    try { saved = (await dbGetSetting(RECOVERY_SAVED_KEY)) !== false; } catch (e) { saved = true; }
    try { has = !!(await readRecoveryCode()); } catch (e) { has = false; }
    // A first run already under way (the sheet opened from app.js while these were read) keeps what it set.
    if (!S.touched) { S.onboard = ob; S.recoverySaved = saved; S.hasCode = has; }
    // Q-37: a short link opened in a browser tab, not the installed app: the code in large type and how to
    // install. On an iPhone the home-screen app has its own storage, so the link itself cannot reach it.
    // Q-70: the code is also left in a cookie, for the installed app's first launch.
    if (opensInstall()) { setInviteCookie(joinToken); track("invite_opened"); S.copied = false; open("install", false); return; }
    if (!c && enabled()) {
      if (!joinToken && cookieToken) joinToken = cookieToken;
      probeHandoff(!!joinToken);
    }
    // A link opened by a member who has not chosen yet: the link already says "join", so straight to the name.
    if (joinToken && enabled() && !c) { if (!isOpen()) open("join-name", true); return; }
    if (c === "connected" && enabled()) {
      await refresh();
      if (resumeOnboarding()) return;
      if (joinToken && S.inClub === false) open("join", false);
    }
  }

  // Q-49: the one join component, used on רישום and on the מועדון tab for a guest: the 8-character code typed in
  // place (any case, spaces and dashes ignored), a link pasted works too. joinWith() takes it from there: joins
  // at once when signed in, else opens sign-up (or sign-in) with the code kept.
  function joinCardHtml(where) {
    var w = esc(where || "add");
    return '<form class="card join-card" data-join-inline="' + w + '" id="joinCard-' + w + '" novalidate>' +
      '<div class="join-card-title">הצטרפות למועדון</div>' +
      '<label class="join-card-label" for="joinCardInput-' + w + '">קוד הצטרפות (8 תווים, מקבוצת המועדון או מה-QR שבמועדון)</label>' +
      '<div class="join-card-row"><input id="joinCardInput-' + w + '" name="code" class="text-input join-card-input" dir="ltr" maxlength="80" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD 2345" />' +
      // Q-62: one filled primary per screen. On רישום that is בחירת תרגיל, so here the join button is secondary; on
      // the guest's מועדון tab it is the screen's only action and stays primary.
      '<button type="submit" class="' + (w === "add" ? "btn-secondary" : "save-btn") + ' join-card-btn">הצטרפות</button></div>' +
      '<div class="join-card-err" role="alert" hidden></div></form>';
  }
  document.addEventListener("submit", function (e) {
    var f = e.target && e.target.closest ? e.target.closest("[data-join-inline]") : null;
    if (!f) return;
    e.preventDefault();
    var raw = String((f.elements.code && f.elements.code.value) || "");
    var code = parseToken(raw);
    var err = f.querySelector(".join-card-err");
    if (!code || !isCode(code)) {
      if (window.haimuniaTransfer && window.haimuniaTransfer.looksLikeTransferCode && window.haimuniaTransfer.looksLikeTransferCode(raw)) { window.haimuniaTransfer.open("take", raw); return; }
      if (err) { err.textContent = "זה לא נראה כמו קוד הצטרפות. הקוד הוא 8 תווים, אותיות ומספרים."; err.hidden = false; }
      return;
    }
    if (err) err.hidden = true;
    joinWith(code);
  });
  window.haimuniaJoin = { cardHtml: joinCardHtml };
  // Q-52: the one install-help component. Every install banner and the join screen read their steps from here.
  window.haimuniaInstall = { kind: browserKind, stepsHtml: function () { return stepsHtml(onIOS()); }, canPrompt: canPromptInstall };
  window.haimuniaConnect = {
    init: init, open: open, close: close, openFirstRun: openFirstRun, forget: forget,
    needsRecoverySave: needsRecoverySave,
    openRecoveryCard: function () { if (!signedIn()) return; readRecoveryCode().then(function (c) { S.code = c; S.copied = false; open("code-view", false); }); },
    membership: membership,
    // Q-83: tests shorten the 15 s step limit; nothing in the app calls this.
    _setStepLimit: function (ms) { STEP_LIMIT_MS = ms > 0 ? ms : 15000; },
    isOpen: isOpen, enabled: enabled, parseToken: parseToken, isCode: isCode, opensInstall: opensInstall, joinWith: joinWith,
    getClient: getClient,
    onChange: function (f) { listeners.push(f); },
    // What the club screen needs to know, nothing more.
    info: function () {
      return { signedIn: signedIn(), inClub: !!(signedIn() && S.inClub), userId: S.user ? S.user.id : null,
        clubId: S.clubId, role: S.role, staff: S.role === "owner" || S.role === "coach", clubName: S.clubName,
        shareDefaults: Object.assign({}, S.shareDefaults || {}) };
    },
    setShareDefaults: function (d) { S.shareDefaults = Object.assign({}, S.shareDefaults || {}, d || {}); changed(); },
    statusLabel: function () {
      if (!enabled()) return null;
      // Q-79: while the account loads, the last known answer, never "not connected" for a member.
      if (!S.accountLoaded && membership() === "member") return { title: "המועדון", sub: "מחוברים וחברים במועדון" };
      if (!S.accountLoaded && S.choice === "connected" && !S.offline) return { title: "המועדון", sub: "בודקים את החיבור…" };
      if (S.choice === "connected" && !signedIn() && !S.offline) return { title: "המועדון", sub: "לא מחוברים בטלפון הזה. נכנסים שוב עם שם המשתמש" };
      if (S.choice !== "connected" || !signedIn()) return { title: "חיבור למועדון", sub: "אפשר להתחבר עם שם משתמש ולהצטרף למועדון" };
      return { title: "המועדון", sub: S.inClub ? "מחוברים וחברים במועדון" : "מחוברים, עדיין לא במועדון" };
    },
    appName: APP_NAME,
  };
})();
