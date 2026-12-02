// F-001 (FINDINGS.md): an iPhone's home-screen app has storage apart from Safari's, so a member who
// logged in a Safari tab and then installed found an empty app. The fix, in the plan's order:
//   3b  a transfer code can be created HERE (src/transfer.js createCode), ported from the old app,
//       and a code made by the old app's own functions still redeems in the installed app;
//   1   the iOS install banner shows on the first visit and says: move the data first, then install;
//   2   the installed app's first launch with an empty log offers the import before anything else.
import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootApp, waitFor } from "./helpers/boot.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const backup = JSON.parse(readFileSync(path.join(root, "test/fixtures/old-app-backup-v1.json"), "utf8"));
// Frozen output of the old app's own transfer functions (see the file's _comment).
const oldVector = JSON.parse(readFileSync(path.join(root, "test/fixtures/old-app-transfer-v1.json"), "utf8"));
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label) { for (let i = 0; i < 300; i++) { if (await fn()) return; await wait(10); } assert.fail("timed out: " + label); }
const $ = (w, s) => w.document.querySelector(s);
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** A fake transfer-put / transfer-take pair with the server's rules: one take, then gone. */
function makeServer() {
  const blobs = new Map();
  const puts = [], takes = [];
  return {
    blobs, puts, takes,
    handle(url, init) {
      const body = JSON.parse(init.body);
      if (url.endsWith("/functions/v1/transfer-put")) {
        puts.push({ url, init, body });
        blobs.set(body.lookup, { iv: body.iv, ciphertext: body.ciphertext });
        return { ok: true, status: 200, json: async () => ({ status: "stored" }) };
      }
      takes.push({ url, init, body });
      const row = blobs.get(body.lookup);
      blobs.delete(body.lookup);
      return row ? { ok: true, status: 200, json: async () => row } : { ok: false, status: 404, json: async () => ({ error: "not_found" }) };
    },
  };
}

async function boot({ installed = false, iphone = false, server = makeServer(), localStorage } = {}) {
  const window = await bootApp({
    localStorage,
    matchMedia: (q) => (installed && /display-mode:\s*standalone/.test(q)),
    beforeScripts: (w) => {
      for (const k of ["DecompressionStream", "CompressionStream", "Blob", "Response", "TextEncoder", "TextDecoder", "AbortController", "atob", "btoa"]) w[k] = globalThis[k];
      w.scrollTo = () => {};
      if (iphone) Object.defineProperty(w.navigator, "userAgent", { value: IPHONE_UA, configurable: true });
      w.fetch = async (url, init) => {
        const u = String(url);
        if (!/\/functions\/v1\/transfer-(put|take)$/.test(u)) return { ok: true, status: 201, json: async () => ({}) }; // usage count
        return server.handle(u, init);
      };
    },
  });
  window.localStorage.setItem("haimunia:usageCountingOff", "1");
  return { window, server };
}
async function enterCode(window, text) {
  $(window, "#transferCode").value = text;
  $(window, "#transferCode").dispatchEvent(new window.Event("input", { bubbles: true }));
  $(window, "[data-transfer-form]").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
}

// ---- 3b: transfer codes --------------------------------------------------------------

test("a code made by the old app's own functions redeems in the new installed app, body weight and settings included", async () => {
  const server = makeServer();
  server.blobs.set(oldVector.put.lookup, { iv: oldVector.put.iv, ciphertext: oldVector.put.ciphertext });
  const { window } = await boot({ installed: true, server });
  window.haimuniaTransfer.open();
  await enterCode(window, oldVector.code);
  await until(() => /הלוג עבר/.test($(window, "#transferBody").textContent), "imported");
  assert.equal(server.takes.length, 1);
  assert.deepEqual(server.takes[0].body, { lookup: oldVector.lookup }, "the new app derives the old app's lookup from the old app's code");
  assert.equal((await window.dbLoadAll()).length, backup.entries.length, "every entry came across");
  assert.ok((await window.dbLoadBodyweight()).some((b) => b.weight === 77.2 && b.date === "2026-11-02"));
  assert.equal(await window.dbGetSetting("haimunia:userName"), "דנה");
  assert.equal(await window.dbGetSetting("haimunia:barWeight"), 15);
});

test("a code created in the Safari tab redeems in the installed app; only ciphertext, the lookup and a random device id go out", async () => {
  const server = makeServer();
  const tab = (await boot({ installed: false, iphone: true, server })).window;
  assert.equal(await tab.importBackupData(Object.assign({}, backup, { bodyweightEntries: [{ id: "bw-s1", date: "2026-11-03", weight: 70.5, ts: 1793200000000 }] })), true);
  tab.haimuniaTransfer.open("create");
  assert.match($(tab, "#transferTitle").textContent, /יצירת קוד העברה/);
  assert.match($(tab, "#transferBody").textContent, /24 שעות/);
  $(tab, "[data-transfer='create']").click();
  await until(() => $(tab, "#transferNewCode"), "code shown");
  const code = $(tab, "#transferNewCode").textContent.trim();
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}-[0-9A-HJKMNP-TV-Z]{5}$/);
  assert.match($(tab, "#transferBody").textContent, /פעם אחת ול-24 שעות/);
  assert.equal(server.puts.length, 1);
  const put = server.puts[0];
  assert.deepEqual(Object.keys(put.body).sort(), ["ciphertext", "device", "iv", "lookup"]);
  assert.match(put.body.lookup, /^[0-9a-f]{64}$/);
  assert.match(put.body.device, /^[A-Za-z0-9-]{16,64}$/, "the shape transfer-put accepts");
  assert.equal(put.body.device, tab.localStorage.getItem("haimunia:transferDeviceId"), "kept in localStorage");
  assert.notEqual(put.body.device, tab.localStorage.getItem("haimunia:usageDeviceId"), "not the usage-count id");
  assert.equal(put.init.credentials, "omit");
  assert.equal(put.init.headers.apikey, tab.HAIMUNIA_CONFIG.cloud.supabasePublishableKey);
  const wire = JSON.stringify(put.body) + JSON.stringify(put.init.headers);
  for (const leak of [code.replace(/-/g, ""), "bodyweightEntries", "70.5", "entries"]) assert.ok(!wire.includes(leak), `no ${leak} on the wire`);
  // Closing drops the shown code; reopening starts at the create button. A second code reuses the device id.
  $(tab, "[data-transfer='close']").click();
  tab.haimuniaTransfer.open("create");
  assert.equal($(tab, "#transferNewCode"), null);
  $(tab, "[data-transfer='create']").click();
  await until(() => $(tab, "#transferNewCode"), "second code shown");
  assert.equal(server.puts.length, 2);
  assert.equal(server.puts[1].body.device, put.body.device, "the same phone sends the same device id");
  $(tab, "[data-transfer='close']").click();

  const home = (await boot({ installed: true, server })).window;
  home.haimuniaTransfer.open();
  await enterCode(home, code.toLowerCase());
  await until(() => /הלוג עבר/.test($(home, "#transferBody").textContent), "imported in the installed app");
  assert.equal((await home.dbLoadAll()).length, backup.entries.length);
  assert.ok((await home.dbLoadBodyweight()).some((b) => b.weight === 70.5));
  assert.equal(server.blobs.size, 1, "single use: the taken blob is gone, only the second code's remains");
});

test("creating a code with nothing logged says so and sends nothing; a server limit shows the old app's message", async () => {
  const server = makeServer();
  const { window } = await boot({ server });
  window.haimuniaTransfer.open("create");
  $(window, "[data-transfer='create']").click();
  await until(() => $(window, "#transferBody [role='alert']"), "empty message");
  assert.match($(window, "#transferBody").textContent, /אין עדיין רישומים להעביר/);
  assert.equal(server.puts.length, 0);

  await window.importBackupData(backup);
  server.handle = () => ({ ok: false, status: 429, json: async () => ({ error: "rate_limited" }) });
  window.haimuniaTransfer.open("create");
  $(window, "[data-transfer='create']").click();
  await until(() => $(window, "#transferBody [role='alert']"), "rate limit message");
  assert.match($(window, "#transferBody").textContent, /יותר מדי קודים/);
  assert.equal($(window, "#transferNewCode"), null);
});

test("the create path reuses the protocol: same alphabet, AAD and HKDF labels, put to transfer-put", () => {
  const src = readFileSync(path.join(root, "src/transfer.js"), "utf8");
  assert.match(src, /var MAX_CIPHERTEXT = 1024 \* 1024;/, "the client refuses what the server would refuse (1 MiB)");
  for (const s of ['"0123456789ABCDEFGHJKMNPQRSTVWXYZ"', '"haimunia-transfer:v1"', '"haimunia-transfer:lookup:v1"', '"haimunia-transfer:key:v1"', '"/functions/v1/transfer-put"', 'new CompressionStream("gzip")']) {
    assert.ok(src.includes(s), `src/transfer.js uses ${s}`);
  }
});

// ---- 1: the iOS install banner --------------------------------------------------------

test("the iOS banner shows on the first visit with nothing logged, and says to move the data before installing", async () => {
  const { window } = await boot({ iphone: true });
  const banner = $(window, "#iosInstallBanner");
  assert.equal(banner.style.display, "block", "shown before the first entry, on the first day");
  const text = banner.textContent;
  assert.doesNotMatch(text, /כדי שהנתונים לא יימחקו/);
  assert.match(text, /נפתחת ריקה עד שמייבאים/);
  assert.match(text, /1\. קודם מגבים[\s\S]*2\. מוסיפים למסך הבית/, "the two steps, in order");
  // Step one: a transfer code, or the existing backup export.
  $(window, "#iosInstallBanner [data-action='open-transfer-create']").click();
  assert.ok(window.haimuniaTransfer.isOpen());
  assert.ok($(window, "[data-transfer='create']"), "the create screen, not the code field");
  window.haimuniaTransfer.close();
  const saved = [];
  window.downloadBackup = (payload, name) => { saved.push([payload, name]); return true; };
  $(window, "#iosInstallBanner [data-action='ios-install-backup']").click();
  await until(() => saved.length === 1, "backup exported");
  assert.match(saved[0][1], /^box-log-backup-/);
});

test("the iOS banner stays hidden in the installed app, off iOS, and once dismissed", async () => {
  assert.equal($((await boot({ iphone: true, installed: true })).window, "#iosInstallBanner").style.display, "none");
  assert.equal($((await boot({ iphone: false })).window, "#iosInstallBanner").style.display, "none");
  assert.equal($((await boot({ iphone: true, localStorage: { "haimunia:iosInstallDismissed": "1" } })).window, "#iosInstallBanner").style.display, "none");
});

// ---- 2: the installed app's first launch ----------------------------------------------

test("Q-70: installed, empty log: the three choices come first, and the old log is their screen 4", async () => {
  const { window } = await boot({ installed: true });
  await waitFor(() => $(window, "#connectOverlay").classList.contains("open"));
  assert.ok(!$(window, "#firstImportOverlay").classList.contains("open"), "no import sheet before the choices");
  assert.ok(!$(window, "#welcomeOverlay").classList.contains("open"), "no welcome sheet");
  $(window, "[data-connect='offline']").click();
  await waitFor(() => $(window, "[data-connect='restore-transfer']"));
  $(window, "[data-connect='restore-transfer']").click();
  assert.ok($(window, "#transferCode"), "the code field of the existing transfer screen");
});

test("without connected mode the earlier first run stays: import offer, then 'start fresh' opens the welcome sheet", async () => {
  // maybeOfferFirstImport() is what app.js runs when there is no cloud config; driven by hand here.
  const { window } = await boot({ installed: true });
  await waitFor(() => $(window, "#connectOverlay").classList.contains("open"));
  window.haimuniaConnect.close();
  assert.equal(window.maybeOfferFirstImport(), true);
  let picked = 0;
  window.HTMLInputElement.prototype.click = function () { if (this.type === "file") picked++; };
  $(window, "[data-action='first-import-file']").click();
  assert.equal(picked, 1, "the existing backup import opens its file picker");
  assert.equal(window.maybeOfferFirstImport(), true, "not answered: offered again");
  $(window, "[data-action='first-import-fresh']").click();
  assert.ok($(window, "#welcomeOverlay").classList.contains("open"));
  assert.equal(window.localStorage.getItem("haimunia:firstImportAnswered"), "1");
  assert.equal(window.maybeOfferFirstImport(), false, "asked once");
  const tab = (await boot({ installed: false })).window;
  assert.equal(tab.maybeOfferFirstImport(), false, "a browser tab never sees the offer");
  const withLog = (await boot({ installed: true })).window;
  await withLog.importBackupData(backup);
  assert.equal(withLog.maybeOfferFirstImport(), false, "a device with entries is not offered the import");
});

test("F-019: body weight, measurements, custom WODs or movements alone also count as a log: no import offer", async () => {
  const cases = {
    "body weight": { bodyweightEntries: [{ id: "bw-1", date: "2026-11-01", weight: 80, ts: 1793000000000 }] },
    measurements: { measureTypes: [{ id: "mt-1", name: "מותניים" }], measureEntries: [{ id: "me-1", typeId: "mt-1", date: "2026-11-01", value: 85, ts: 1793000000000 }] },
    "a custom WOD": { customWods: [{ id: "customwod-1", name: "שלי", category: "Custom", scoreType: "time", desc: "", timeCapSeconds: 600 }] },
    "a custom movement": { customMovements: [{ id: "custom-1", name: "Sled Push", category: "Other" }] },
  };
  for (const [label, data] of Object.entries(cases)) {
    const { window } = await boot({ installed: true });
    assert.equal(window.maybeOfferFirstImport(), true, "an empty device is offered the import");
    window.closeFirstImport(false);
    assert.equal(await window.importBackupData({ app: "box-log", version: 1, ...data }), true, label + " imported");
    assert.equal(window.totalLoggedEntries(), 0, "no lifts or WOD results");
    assert.equal(window.maybeOfferFirstImport(), false, `a device with only ${label} is not offered the import`);
    assert.equal(window.hasAnyMemberData(), true);
  }
  const { window } = await boot({ installed: true });
  assert.equal(window.hasAnyMemberData(), false, "and an empty device still has none");
});

test("F-024: on the log screen the iOS banner is one line, steps aside once an exercise is picked, and keeps its full card one tap away", async () => {
  const { window } = await boot({ iphone: true });
  const banner = $(window, "#iosInstallBanner");
  assert.equal(banner.style.display, "block", "F-001: shown on the first visit in a Safari tab");
  window.render();
  assert.ok(banner.classList.contains("install-dock--compact"), "log screen, nothing picked: one line");
  assert.match(banner.querySelector(".install-dock-line").textContent, /קודם מגבים/);
  assert.ok(banner.querySelector(".install-dock-line [data-action='ios-install-expand']"));
  assert.ok(banner.querySelector(".install-dock-line [data-action='dismiss-ios-install-hint']"));

  await window.addMovement("F024 Squat", "Squat"); // picks it, as the picker does
  window.render();
  assert.ok(banner.classList.contains("install-dock--tucked"), "an exercise picked: the dock steps aside");
  const link = $(window, "#content #iosInstallInline [data-action='ios-install-expand']");
  assert.ok(link, "and a link under the controls offers it");
  link.click();
  assert.ok(!banner.classList.contains("install-dock--compact") && !banner.classList.contains("install-dock--tucked"), "the full card, on request");
  assert.ok(banner.querySelector("[data-action='open-transfer-create']") && banner.querySelector("[data-action='ios-install-backup']"), "with both buttons");
  assert.equal($(window, "#iosInstallInline"), null);

  window.document.getElementById("tabHistoryBtn").click();
  assert.ok(!banner.classList.contains("install-dock--compact") && !banner.classList.contains("install-dock--tucked"), "other tabs: the full card, as before");
  window.document.getElementById("tabAddBtn").click();
  assert.ok(banner.classList.contains("install-dock--tucked"), "back on the log screen with the exercise still picked: aside again");
  $(window, "#iosInstallInline [data-action='ios-install-expand']").click();
  banner.querySelector("[data-action='dismiss-ios-install-hint']").click();
  assert.equal(banner.style.display, "none");
  window.render();
  assert.equal($(window, "#iosInstallInline"), null, "dismissed: no link either");
  assert.equal(window.localStorage.getItem("haimunia:iosInstallDismissed"), "1");
});

// Q-82: transfer-put's own 503 { error: "full" } is an answer, never retried; a bare 503 (the function did not run)
// is retried once, about 1.5 s later, and the code then shows.
test("Q-82: creating a code: 503 'full' says so at once; a bare 503 then 200 shows the code after one retry", async () => {
  for (const [first, wantCode] of [[{ ok: false, status: 503, json: async () => ({ error: "full" }) }, false], [{ ok: false, status: 503, json: async () => ({}) }, true]]) {
    const server = makeServer();
    const handle = server.handle.bind(server);
    let n = 0;
    server.handle = (url, init) => { if (url.endsWith("/transfer-put") && n++ === 0) { server.puts.push({ url, init, body: JSON.parse(init.body) }); return first; } return handle(url, init); };
    const tab = (await boot({ installed: false, iphone: true, server })).window;
    assert.equal(await tab.importBackupData(backup), true);
    tab.haimuniaTransfer.open("create");
    $(tab, "[data-transfer='create']").click();
    if (wantCode) {
      for (let i = 0; i < 400 && !$(tab, "#transferNewCode"); i++) await wait(10);
      assert.ok($(tab, "#transferNewCode"), "the code after the retry");
      assert.equal(server.puts.length, 2, "one retry");
    } else {
      await until(() => /השרת עמוס כרגע/.test($(tab, "#transferBody").textContent), "full");
      await wait(1800);
      assert.equal(server.puts.length, 1, "'full' is not retried");
    }
  }
});
