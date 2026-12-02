"use strict";
// ---- Transfer code: bring a log over from the old app --------------------------------
//
// The old app (haimuniya.github.io) encrypts a backup ON THE PHONE and uploads only ciphertext,
// under a lookup derived from a one-time code the member copies. This side takes it once, decrypts
// it ON THIS PHONE and merges it through the same import path as a backup file. The key exists only
// in the code: the server never sees it, so it cannot read the log (body weight included).
// The protocol is fixed by haimunia-app-demo (docs/club/research.md D, test/transfer-edge-functions.test.mjs):
//   code      13 random bytes, shown as 21 Crockford base32 characters (4-4-4-4-5)
//   HKDF      SHA-256, empty salt; info "haimunia-transfer:lookup:v1" -> 32 bytes (hex = lookup)
//                                       "haimunia-transfer:key:v1"    -> AES-GCM-256 key
//   AES-GCM   12-byte IV, AAD "haimunia-transfer:v1"; plaintext = gzip(JSON backup, optional "prefs")
//   take      POST {supabaseUrl}/functions/v1/transfer-take {lookup} -> {iv, ciphertext} (base64), ONCE
//
// Taking a code: installed app only. An iPhone's home-screen app has storage separate from Safari's,
// so a log imported in a browser tab would be invisible to the installed app. The decrypted data
// stays in memory while the dialog is open and is never written anywhere except through the import.
//
// Creating a code (F-001, step 3b): ported as is from the old app (haimuniya/haimunia-app, app.js
// createTransferCode), same bytes on the wire, so a member who logged in a Safari tab of this app
// hands the log to the installed app. No new crypto: the same HKDF, AES-GCM, gzip and
//   put       POST {supabaseUrl}/functions/v1/transfer-put {lookup, iv, ciphertext, device}
// device: transferDeviceId() (app.js), a random id for this phone; the server limits 3 puts per
// device a day and keeps only an HMAC. The old app sends no device; the format is otherwise the same.
// plaintext = gzip(JSON of buildBackupPayload() plus "prefs" from transferPrefs()). The server
// accepts puts from haimunia.pages.dev since haimunia-app-demo F-001.
//
// Classic script, one IIFE, exports window.haimuniaTransfer. Reads esc, isStandalone, importBackupData,
// downloadBackup, todayISO, render, buildBackupPayload, transferPrefs, transferDeviceId, showToast from the shared
// scope, only inside function bodies.
(function () {
  var ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  var CODE_CHARS = 21, CODE_BYTES = 13;
  var AAD = "haimunia-transfer:v1";
  var INFO_LOOKUP = "haimunia-transfer:lookup:v1", INFO_KEY = "haimunia-transfer:key:v1";
  var MAX_PLAIN = 25 * 1024 * 1024; // the same cap as a backup file
  var MAX_CIPHERTEXT = 1024 * 1024; // the server's cap (transfer-put, haimunia-app-demo 202611140002; the old app checks 5 MiB and gets a 413)
  var TIMEOUT_MS = 20000;

  var T = { mode: "take", view: "", busy: false, error: "", draft: "", payload: null, message: "", code: "" };
  var opener = null;

  function el(id) { return document.getElementById(id); }
  function isOpen() { var o = el("transferOverlay"); return !!(o && o.classList.contains("open")); }
  function cfg() { return (window.HAIMUNIA_CONFIG && window.HAIMUNIA_CONFIG.cloud) || null; }
  function installed() { return typeof isStandalone === "function" ? isStandalone() : false; }
  function webCrypto() { return window.crypto && window.crypto.subtle ? window.crypto : null; }

  // ---- The code ----------------------------------------------------------------------
  /** The 13 bytes behind a typed code, or null. Case, spaces and dashes do not matter; O reads as 0, I and L as 1. */
  function decodeCode(text) {
    var s = String(text == null ? "" : text).toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
    if (s.length !== CODE_CHARS) return null;
    var bits = 0, acc = 0, out = [];
    for (var i = 0; i < s.length; i++) {
      var v = ALPHABET.indexOf(s.charAt(i));
      if (v < 0) return null;
      acc = (acc << 5) | v; bits += 5;
      if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); acc &= (1 << bits) - 1; }
    }
    return out.length === CODE_BYTES ? new Uint8Array(out) : null;
  }
  /** 13 bytes -> 21 Crockford base32 characters, 4-4-4-4-5. The old app's transferEncodeCode. */
  function encodeCode(bytes) {
    var out = "", acc = 0, bits = 0;
    for (var i = 0; i < bytes.length; i++) {
      acc = (acc << 8) | bytes[i]; bits += 8;
      while (bits >= 5) { bits -= 5; out += ALPHABET.charAt((acc >> bits) & 31); acc &= (1 << bits) - 1; }
    }
    if (bits > 0) out += ALPHABET.charAt((acc << (5 - bits)) & 31);
    return [out.slice(0, 4), out.slice(4, 8), out.slice(8, 12), out.slice(12, 16), out.slice(16)].join("-");
  }
  function groupCode(text) {
    var s = String(text || "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, CODE_CHARS);
    return [s.slice(0, 4), s.slice(4, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16)].filter(Boolean).join("-");
  }
  var enc = function (t) { return new TextEncoder().encode(t); };
  var hex = function (u8) { return Array.prototype.map.call(u8, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); };
  function toB64(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(b64) { var bin = atob(b64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }

  async function derive(codeBytes, usage) {
    var subtle = webCrypto().subtle;
    var base = await subtle.importKey("raw", codeBytes, "HKDF", false, ["deriveBits", "deriveKey"]);
    var salt = new Uint8Array(0);
    var lookup = new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt, info: enc(INFO_LOOKUP) }, base, 256));
    var key = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt, info: enc(INFO_KEY) }, base, { name: "AES-GCM", length: 256 }, false, [usage || "decrypt"]);
    return { lookup: hex(lookup), key: key };
  }
  async function gzip(bytes) {
    var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** Build, encrypt and upload one transfer: the old app's createTransferCode. Resolves to the code; throws Error(<reason>). */
  // Q-82: one retry, about 1.5 s later, when the function did not answer: a 502/503/504 from the platform (a cold
  // Edge Function start in the lab, run 46875111811) or no answer at all. A 503 means the function did not run, so a
  // code is not used up by it. retryable(res) can veto a 503 that is a real answer (transfer-put's 503 "full").
  // The busy state stays on through the retry: the caller is still awaiting.
  var RETRY_MS = 1500;
  var RETRY_STATUS = { 502: true, 503: true, 504: true };
  function pause(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function postWithRetry(url, init, retryable) {
    for (var attempt = 0; ; attempt++) {
      var ctl = typeof AbortController === "function" ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT_MS);
      var res = null, netErr = false;
      try { res = await fetch(url, Object.assign({}, init, { signal: ctl ? ctl.signal : undefined })); }
      catch (e) { netErr = true; } finally { clearTimeout(timer); }
      var again = attempt === 0 && (netErr || (!!RETRY_STATUS[res.status] && (!retryable || await retryable(res))));
      if (!again) {
        if (netErr) throw new Error("network_after_retry");
        return res;
      }
      await pause(RETRY_MS);
    }
  }
  // transfer-put answers 503 { error: "full" } on purpose (haimunia-app-demo _shared/transfer.mjs): that is not retried.
  async function isFull(res) {
    try { var r = res.clone ? res.clone() : res; var b = await r.json(); return !!(b && b.error === "full"); } catch (e) { return false; }
  }

  async function createCode() {
    var c = cfg();
    if (!c || !c.supabaseUrl || !c.supabasePublishableKey) throw new Error("not_configured");
    if (!webCrypto() || typeof CompressionStream !== "function") throw new Error("no_crypto");
    var codeBytes = webCrypto().getRandomValues(new Uint8Array(CODE_BYTES));
    var d = await derive(codeBytes, "encrypt");
    var payload = Object.assign(await buildBackupPayload(), { prefs: typeof transferPrefs === "function" ? transferPrefs() : {} });
    var plain = await gzip(enc(JSON.stringify(payload)));
    var iv = webCrypto().getRandomValues(new Uint8Array(12));
    var ct = new Uint8Array(await webCrypto().subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: enc(AAD) }, d.key, plain));
    if (ct.length > MAX_CIPHERTEXT) throw new Error("too_large_put");
    var res;
    try {
      res = await postWithRetry(c.supabaseUrl.replace(/\/+$/, "") + "/functions/v1/transfer-put", {
        method: "POST", headers: { "Content-Type": "application/json", apikey: c.supabasePublishableKey },
        body: JSON.stringify({ lookup: d.lookup, iv: toB64(iv), ciphertext: toB64(ct), device: transferDeviceId() }),
        credentials: "omit", cache: "no-store",
      }, async function (r) { return !(r.status === 503 && await isFull(r)); });
    } catch (e) { throw new Error("network_put"); }
    if (res.status === 429) throw new Error("rate_limited_put");
    if (res.status === 503 && await isFull(res)) throw new Error("full");
    if (res.status === 413) throw new Error("too_large_put");
    if (!res.ok) throw new Error("server");
    return encodeCode(codeBytes);
  }
  async function gunzip(bytes) {
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    var reader = stream.getReader(), chunks = [], total = 0;
    for (;;) {
      var r = await reader.read();
      if (r.done) break;
      total += r.value.length;
      if (total > MAX_PLAIN) { try { await reader.cancel(); } catch (e) {} throw new Error("too_large"); }
      chunks.push(r.value);
    }
    var out = new Uint8Array(total), at = 0;
    chunks.forEach(function (c) { out.set(c, at); at += c.length; });
    return out;
  }

  /** Everything between the typed code and the decoded backup. Throws an Error whose message is a reason code. */
  async function fetchAndDecrypt(code) {
    var c = cfg();
    if (!c || !c.supabaseUrl) throw new Error("not_configured");
    if (!webCrypto() || typeof DecompressionStream !== "function") throw new Error("no_crypto");
    var bytes = decodeCode(code);
    if (!bytes) throw new Error("bad_code");
    var d = await derive(bytes);
    var res;
    try {
      res = await postWithRetry(c.supabaseUrl + "/functions/v1/transfer-take", {
        method: "POST", headers: { "Content-Type": "application/json", apikey: c.supabasePublishableKey },
        body: JSON.stringify({ lookup: d.lookup }), cache: "no-store", credentials: "omit",
      });
    } catch (e) { throw new Error("network"); }
    if (res.status === 404) throw new Error("not_found");
    if (res.status === 429) throw new Error("rate_limited");
    if (!res.ok) throw new Error("server");
    var body;
    try { body = await res.json(); } catch (e) { throw new Error("server"); }
    var plain;
    try {
      plain = await webCrypto().subtle.decrypt({ name: "AES-GCM", iv: fromB64(body.iv), additionalData: enc(AAD) }, d.key, fromB64(body.ciphertext));
    } catch (e) { throw new Error("decrypt"); }
    var json;
    try { json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await gunzip(new Uint8Array(plain)))); }
    catch (e) { throw new Error(e && e.message === "too_large" ? "too_large" : "unreadable"); }
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("unreadable");
    return json;
  }

  var ERRORS = {
    bad_code: "הקוד לא נראה תקין. הוא באורך 21 תווים, למשל XXXX-XXXX-XXXX-XXXX-XXXXX.",
    not_found: "הקוד לא נמצא, או שכבר נוצל. הוא תקף פעם אחת ו-24 שעות בלבד. אפשר ליצור קוד חדש במקום שבו נוצר.",
    rate_limited: "יותר מדי ניסיונות. אפשר לנסות שוב בעוד רבע שעה.",
    network: "אין חיבור כרגע. אפשר לנסות שוב כשהחיבור חוזר. הקוד לא נוצל.",
    server: "השרת לא ענה כמו שצריך. אפשר לנסות שוב בעוד רגע.",
    decrypt: "לא הצלחנו לפענח את ההעברה. ייתכן שהקוד נכתב לא נכון. אפשר ליצור קוד חדש.",
    unreadable: "ההעברה התקבלה אבל אי אפשר לקרוא אותה. אפשר ליצור קוד חדש.",
    too_large: "ההעברה גדולה מדי (מעל 25MB). אפשר להשתמש בקובץ גיבוי.",
    no_crypto: "הדפדפן הזה לא תומך בהעברה מוצפנת. אפשר להשתמש בקובץ גיבוי.",
    not_configured: "ההעברה לא מוגדרת בגרסה הזאת.",
    // Creating a code: the old app's messages (TRANSFER_ERRORS), same wording.
    network_put: "אין חיבור כרגע. אפשר לנסות שוב כשהחיבור חוזר.",
    rate_limited_put: "נוצרו היום יותר מדי קודים מהטלפון הזה או מהרשת הזאת. אפשר לנסות שוב מחר, או להשתמש בקובץ גיבוי.",
    full: "השרת עמוס כרגע. אפשר לנסות שוב בעוד שעה, או להשתמש בקובץ גיבוי.",
    too_large_put: "היומן גדול מדי להעברה בקוד. אפשר להשתמש בקובץ גיבוי.",
    empty: "אין עדיין רישומים להעביר. אפשר להתקין ולהתחיל לרשום ישר באפליקציה המותקנת.",
  };
  function hasData() {
    if (typeof hasAnyMemberData === "function") return hasAnyMemberData(); // app.js, F-019: the same rule as the first-launch sheet
    var n = typeof totalLoggedEntries === "function" ? totalLoggedEntries() : 1;
    var bw = typeof bodyweightEntries !== "undefined" && bodyweightEntries ? bodyweightEntries.length : 0;
    var me = typeof measureEntries !== "undefined" && measureEntries ? measureEntries.length : 0;
    return n + bw + me > 0;
  }

  // ---- Flow --------------------------------------------------------------------------
  async function submit(form) {
    var code = String(form.elements.code.value || "");
    // Q-42: an 8-character join code typed here goes to joining the club instead.
    var conn = window.haimuniaConnect;
    var join = conn && conn.parseToken ? conn.parseToken(code) : null;
    if (join && conn.isCode(join)) { close(); conn.joinWith(join); return; }
    T.draft = groupCode(code);
    if (!decodeCode(code)) { T.error = ERRORS.bad_code; return paint(); }
    T.busy = true; T.error = ""; paint();
    var data;
    try { data = await fetchAndDecrypt(code); }
    catch (e) {
      T.busy = false; T.error = ERRORS[e && e.message] || ERRORS.server; return paint();
    }
    // The code is now spent. Keep what came in memory until it is safely imported or saved as a file.
    T.payload = data; T.draft = ""; T.busy = false;
    await runImport();
  }
  async function runImport() {
    if (!T.payload) return;
    T.busy = true; T.error = ""; paint();
    var ok = false;
    try { ok = await importBackupData(T.payload, { prefs: T.payload.prefs }); } catch (e) { ok = false; }
    T.busy = false;
    if (ok) { T.payload = null; T.view = "done"; T.message = "הלוג עבר לטלפון הזה."; try { if (window.HaimuniaUsage) window.HaimuniaUsage.count("migration_completed"); } catch (e) { /* never in the way */ } }
    else { T.view = "keep"; }
    paint();
  }
  async function runCreate() {
    if (T.busy) return;
    if (!hasData()) { T.error = ERRORS.empty; return paint(); }
    T.busy = true; T.error = ""; paint();
    try { T.code = await createCode(); }
    catch (e) { T.error = ERRORS[e && e.message] || ERRORS.server; }
    T.busy = false; paint();
  }
  function copyCode() {
    var code = T.code;
    if (!code) return;
    var toast = function (t) { if (typeof showToast === "function") showToast(t); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(function () { toast("הקוד הועתק"); }, function () { toast("לא הצלחנו להעתיק. אפשר לסמן ולהעתיק ידנית"); });
    } else toast("אפשר לסמן את הקוד ולהעתיק ידנית");
  }
  function saveFile() {
    if (!T.payload) return;
    var copy = Object.assign({}, T.payload); delete copy.prefs;
    if (typeof downloadBackup === "function") downloadBackup(copy, "box-log-transfer-" + todayISO() + ".json");
  }

  // ---- Screens -----------------------------------------------------------------------
  function head(t, sub) {
    return '<div style="text-align:center; margin-bottom:16px;"><div style="font-weight:800; font-size:var(--fs-4); margin-bottom:4px;">' + esc(t) + "</div>" +
      (sub ? '<div style="color:var(--steel); font-size:var(--fs-2); line-height:1.55;">' + esc(sub) + "</div>" : "") + "</div>";
  }
  function createHtml() {
    if (T.busy) return head("מצפין ושולח…", "ההצפנה קורית בטלפון הזה.");
    if (T.code) {
      return head("הקוד שלכם", "") +
        '<div id="transferNewCode" class="mono" dir="ltr" style="font-size:var(--fs-5); font-weight:700; letter-spacing:1px; text-align:center; color:var(--chalk); margin:0 0 12px; user-select:all; -webkit-user-select:all;">' + esc(T.code) + "</div>" +
        '<button type="button" class="save-btn" data-transfer="copy" style="max-width:none; margin-bottom:12px;">העתקת הקוד</button>' +
        '<div style="color:var(--steel); font-size:var(--fs-2); line-height:1.55; margin-bottom:14px;">הקוד מוצג פעם אחת. הוא תקף פעם אחת ול-24 שעות. באפליקציה המותקנת במסך הבית: הגדרות ← מתקדם ← הזנת קוד העברה, ומדביקים. היומן כאן לא נמחק.</div>' +
        '<div style="text-align:center;"><button type="button" class="link-btn link-btn--tap" data-transfer="close">סגירה</button></div>';
    }
    return head("העברה לאפליקציה המותקנת", "האפליקציה במסך הבית נפתחת ריקה. קוד העברה מעביר אליה את כל היומן: אימונים, תרגילים ואימונים שהוספתם, משקל גוף, מדידות, הערות והגדרות. הכול מוצפן כאן בטלפון לפני שליחה, והשרת לא יכול לקרוא אותו. הקוד תקף פעם אחת ול-24 שעות.") +
      (T.error ? '<div role="alert" class="settings-warn">⚠️<span>' + esc(T.error) + "</span></div>" : "") +
      '<button type="button" class="save-btn" data-transfer="create" style="max-width:none; margin-bottom:10px;">יצירת קוד העברה</button>' +
      '<div style="text-align:center;"><button type="button" class="link-btn link-btn--tap" data-transfer="close">ביטול</button></div>';
  }
  function viewHtml() {
    if (T.mode === "create") return createHtml();
    if (T.busy) return head("רגע, מעבירים…", "הפענוח קורה בטלפון הזה.");
    // Q-42: after a transfer the guided first run goes straight on to joining the club.
    if (T.view === "done") {
      var joinNext = !!(window.haimuniaConnect && window.haimuniaConnect.enabled() && !window.haimuniaConnect.info().inClub);
      return head("ההעברה הושלמה", T.message) +
        (joinNext ? '<button type="button" class="save-btn" data-transfer="to-join" style="max-width:none; margin-bottom:10px;">המשך: הצטרפות למועדון</button>' +
          '<div style="text-align:center;"><button type="button" class="link-btn link-btn--tap" data-transfer="close">אחר כך</button></div>'
          : '<button type="button" class="save-btn" data-transfer="close" style="max-width:none;">סגירה</button>');
    }
    if (T.view === "keep") {
      return head("ההעברה התקבלה ולא נשמרה עדיין", "הקוד כבר נוצל, אבל הנתונים עדיין כאן. אפשר לנסות לייבא שוב, או לשמור אותם כקובץ גיבוי. כשסוגרים את החלון הם נמחקים מהזיכרון.") +
        '<button type="button" class="save-btn" data-transfer="retry" style="max-width:none; margin-bottom:10px;">ניסיון חוזר לייבא</button>' +
        '<button type="button" class="chip-btn" data-transfer="file" style="width:100%; margin-bottom:10px;">שמירה כקובץ גיבוי</button>' +
        '<div style="text-align:center;"><button type="button" class="link-btn link-btn--tap" data-transfer="close">סגירה בלי לשמור</button></div>';
    }
    if (!installed()) {
      return head("קודם מתקינים", "ההעברה נעשית רק באפליקציה שהותקנה במסך הבית. קודם מוסיפים את האפליקציה למסך הבית, פותחים אותה מהאייקון, ואז מדביקים את הקוד כאן.") +
        '<button type="button" class="save-btn" data-transfer="close" style="max-width:none; margin-bottom:10px;">הבנתי</button>' +
        '<div style="text-align:center;"><button type="button" class="link-btn link-btn--tap" data-transfer="to-create">רוצים להעביר מכאן? יצירת קוד העברה</button></div>';
    }
    return head("הזנת קוד העברה", "יוצרים קוד העברה באפליקציה הישנה או באימוניה שבדפדפן, ומדביקים אותו כאן. הוא תקף פעם אחת ו-24 שעות. הרישומים, כולל משקל הגוף, עוברים מוצפנים ומתווספים לנתונים שכבר יש כאן.") +
      (T.error ? '<div role="alert" class="settings-warn">⚠️<span>' + esc(T.error) + "</span></div>" : "") +
      '<form data-transfer-form novalidate>' +
      '<label for="transferCode" style="display:block; color:var(--steel); font-size:var(--fs-1); margin-bottom:6px;">קוד העברה (21 תווים, מהאפליקציה הישנה)</label>' +
      '<input id="transferCode" name="code" class="text-input" type="text" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="26" inputmode="text" placeholder="XXXX-XXXX-XXXX-XXXX-XXXXX" value="' + esc(T.draft) + '" style="margin-bottom:14px; text-align:center; letter-spacing:1px;" />' +
      '<button type="submit" class="save-btn" style="max-width:none; margin-bottom:10px;">העברה</button></form>' +
      '<div style="text-align:center;"><button type="button" class="link-btn link-btn--tap" data-transfer="close">ביטול</button></div>';
  }
  function paint() {
    var body = el("transferBody");
    if (!body) return;
    body.innerHTML = viewHtml();
    var f = body.querySelector("input, button.save-btn");
    if (f && !T.busy) { try { f.focus(); } catch (e) {} }
  }

  /** open() or open("take"): enter a code. open("create"): make one here. */
  function open(mode, draft) {
    var o = el("transferOverlay");
    if (!o) return;
    T = { mode: mode === "create" ? "create" : "take", view: "", busy: false, error: "", draft: draft ? groupCode(draft) : "", payload: null, message: "", code: "" };
    var title = el("transferTitle");
    if (title) title.textContent = T.mode === "create" ? "יצירת קוד העברה" : "הזנת קוד העברה";
    opener = document.activeElement;
    document.body.style.overflow = "hidden";
    o.classList.add("open");
    paint();
  }
  function close() {
    var o = el("transferOverlay");
    if (!o) return;
    o.classList.remove("open");
    T.payload = null; T.draft = ""; T.code = ""; // a created code is shown once
    if (typeof releaseScrollLockIfLastDialog === "function") releaseScrollLockIfLastDialog(); else document.body.style.overflow = "";
    if (opener && typeof opener.focus === "function") { try { opener.focus(); } catch (e) {} }
    opener = null;
    if (typeof render === "function") render();
  }

  function onClick(e) {
    var t = e.target.closest && e.target.closest("[data-transfer]");
    if (!t) return;
    var a = t.getAttribute("data-transfer");
    if (a === "close") close();
    else if (a === "retry") runImport();
    else if (a === "file") saveFile();
    else if (a === "to-create") { T.mode = "create"; T.error = ""; var h = el("transferTitle"); if (h) h.textContent = "יצירת קוד העברה"; paint(); }
    else if (a === "create") runCreate();
    else if (a === "copy") copyCode();
    else if (a === "to-join") { close(); if (window.haimuniaConnect) window.haimuniaConnect.open("choice", true); }
  }
  function onSubmit(e) {
    var f = e.target.closest && e.target.closest("[data-transfer-form]");
    if (!f) return;
    e.preventDefault();
    if (!T.busy) submit(f);
  }
  function onInput(e) {
    if (e.target && e.target.id === "transferCode") {
      var g = groupCode(e.target.value);
      if (g !== e.target.value) e.target.value = g;
    }
  }
  document.addEventListener("click", onClick);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("input", onInput);

  // Q-42: 21 letters and digits (any case, dashes and spaces ignored) is a transfer code, wherever it is typed.
  function looksLikeTransferCode(text) { return String(text || "").replace(/[\s-]/g, "").length === CODE_CHARS && !!decodeCode(text); }
  window.haimuniaTransfer = { open: open, close: close, isOpen: isOpen, decodeCode: decodeCode, looksLikeTransferCode: looksLikeTransferCode, groupCode: groupCode, fetchAndDecrypt: fetchAndDecrypt,
    encodeCode: encodeCode, createCode: createCode };
})();
