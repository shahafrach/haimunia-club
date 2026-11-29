#!/usr/bin/env node
// The first minute, end to end, in a real browser on a real phone viewport.
//
// WHAT THIS GUARDS (design spec §1). The audit's top-ranked friction finding
// was not a bug in any one surface — it was that four of them competed for a
// new member's first load, each asking for something before the app had
// given them anything: the welcome sheet (name AND box-start date), the
// five-screen explainer as a gate, a celebration, and the install banner,
// with two consecutive primary buttons both reading בואו נתחיל. 8afbc57
// fixed the STACKING. §1.2 re-sequenced them, and this is what keeps them
// sequenced.
//
// WHY IN A BROWSER, when test/first-run-sequence.test.mjs already covers the
// same rules in jsdom. Three of the claims here are not expressible there:
// that the tour card lands above the fold on a 390x844 screen and below the
// exercise picker (jsdom returns 0x0 for every rect); that the consent
// card's two buttons are genuinely identical in rendered size and computed
// contrast, which is the entire point of that card (research 4.2: accept and
// reject must be equally prominent, and a decline styled as a grey link is
// not a decline); and that the whole sequence runs without a console error
// against the real cloud.js, whose backup opt-out this hands the member's
// answer to.
//
// THE MEASUREMENT THIS PINS. Driven on a genuinely fresh profile, cold open
// to a saved first set went from 5 taps and 2 blocking full-screen surfaces
// to 4 taps and 1. The tap budget is asserted at the end, because the number
// creeping back up is exactly how this regresses.
//
// Local-only by design (see lib/target.mjs): it boots against the mock
// Supabase client, never a deployed site, because it drives the cloud-backup
// consent decision.
import { chromium } from "playwright";
import { resolveLocalOnlyTarget } from "./lib/target.mjs";
import { consoleErrorCollector, openSettings } from "./lib/actions.mjs";
import { installMockCloud } from "./lib/mockCloud.mjs";

let failed = false;
function check(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failed = true;
}

const openOverlays = (page) =>
  page.evaluate(() => [...document.querySelectorAll(".modal-overlay.open")].map((el) => el.id));
const installShown = (page) =>
  page.evaluate(() => document.getElementById("installBanner").style.display === "block");

const target = await resolveLocalOnlyTarget();
console.log(`Target: ${target.url} (local static server)`);

const browser = await chromium.launch();
// The audit's own device profile. 390x844 is where the tour card has to fit
// above the fold and where the install dock's 163px used to bury the nav.
const page = await browser.newPage({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "he-IL",
});
const errors = await consoleErrorCollector(page);
await installMockCloud(page);

// Every tap a member makes is counted, so the headline number this whole
// section exists to move cannot regress silently.
let taps = 0;
async function tap(selector, opts) {
  await page.click(selector, opts);
  taps += 1;
}

await page.goto(target.url, { waitUntil: "domcontentloaded" });
await page.waitForSelector("#app", { state: "visible", timeout: 15000 });
// Q-70: the first surface is the three choices (join, an account, without the club); the name is asked on the
// join screen, the box-start date in Settings. Scenarios run offline: "המשך בלי מועדון", then screen 4's "אין לי".
await page.waitForSelector("#connectOverlay.open [data-connect='go-join-name']", { timeout: 8000 });

// ---- S1: one surface, nothing to type ----------------------------------
const s1 = await page.evaluate(() => {
  const off = document.querySelector("#connectBody [data-connect='offline']");
  return {
    primary: [...document.querySelectorAll("#connectBody button.save-btn")].map((b) => b.textContent.trim()).join("|"),
    skip: off.textContent.trim(),
    skipHeight: off.getBoundingClientRect().height,
    typed: document.querySelectorAll("#connectBody input").length,
  };
});
check("S1: the three choices are the only thing on screen", (await openOverlays(page)).join() === "connectOverlay");
check("S1: nothing is behind it either", (await installShown(page)) === false);
check("S1: nothing to type yet", s1.typed === 0, String(s1.typed));
check("S1: one primary, and it is not בואו נתחיל", s1.primary === "הצטרפות למועדון", s1.primary);
check("S1: the way out is a real 44px target", s1.skip === "המשך בלי מועדון" && s1.skipHeight >= 44,
  `${s1.skip} @ ${Math.round(s1.skipHeight)}px`);

await tap("[data-connect='offline']");
await page.waitForSelector("#connectOverlay.open [data-connect='restore-skip']", { timeout: 5000 });

// ---- S2: the explainer is offered, not imposed -------------------------
// Q-70: on an empty phone, screen 4 ("יש לך אימונים קודמים?") is the one thing after the choice. The explainer is
// still not a gate.
check("S2: after the choice only screen 4 opens", (await openOverlays(page)).join(",") === "connectOverlay",
  (await openOverlays(page)).join(", "));
await tap("[data-connect='restore-skip']");
await page.waitForTimeout(300);
check("S2: after 'אין לי' nothing is open", (await openOverlays(page)).length === 0,
  (await openOverlays(page)).join(", "));
// The tour card left רישום (the explainer lives in Settings, §1.5 below); the first action on the logging screen is
// the exercise picker.
const s2 = await page.evaluate(() => {
  const picker = document.querySelector("[data-action='open-picker']");
  return { tour: !!document.querySelector("#content [data-action='open-onboarding']"), pickerTop: picker ? picker.getBoundingClientRect().top : -1 };
});
check("S2: no tour card stands before the work", s2.tour === false);
check("S2: בחירת תרגיל is on the first screen", s2.pickerTop >= 0 && s2.pickerTop < 844, `picker@${Math.round(s2.pickerTop)}`);
check("S6: the install dock is not on the first screen", (await installShown(page)) === false,
  "it used to be the largest block on an empty first-run screen");

// ---- S3: the explainer's own copy --------------------------------------
await openSettings(page);
await page.click("#settingsBody [data-action='open-onboarding']");
await page.waitForFunction(() => document.getElementById("onboardingOverlay").classList.contains("open"), { timeout: 5000 });
const s3 = await page.evaluate(() => ({
  primary: document.querySelector("#onboardingOverlay [data-action='close-onboarding'].save-btn").textContent.trim(),
  note: document.getElementById("onboardingReopenNote")?.textContent.trim() || null,
  rows: document.querySelectorAll("#onboardingOverlay .flex.items-center.gap-10").length,
  alone: [...document.querySelectorAll(".modal-overlay.open")].length,
}));
// Also what makes the tour card's own "חמשת המסכים" true rather than
// hopeful: the card promises a count, so the count is asserted.
check("S3: one row per screen — the four this edition has, and מועדון (Q-62)", s3.rows === 5, String(s3.rows));
check("S3: its primary no longer duplicates S1's", s3.primary === "הבנתי, קדימה" && s3.primary !== s1.primary,
  `${s1.primary} then ${s3.primary}`);
check("S3: it says it can be reopened, which is what makes skipping it free", !!s3.note, s3.note || "missing");
check("S3: still one surface at a time", s3.alone === 1);
await page.click("[data-action='close-onboarding']");
await page.waitForFunction(() => !document.getElementById("onboardingOverlay").classList.contains("open"), { timeout: 5000 });
await page.waitForTimeout(300);

// ---- the actual job: log a set ----------------------------------------
await tap("[data-action='open-picker']");
await page.waitForFunction(() => document.getElementById("pickerOverlay")?.classList.contains("open"), { timeout: 5000 });
await tap(".modal-list .movement-btn[data-id] >> nth=0");
await page.waitForFunction(() => !document.getElementById("pickerOverlay").classList.contains("open"), { timeout: 5000 });
await tap("#bottomBarBtn");
await page.waitForFunction(() => document.getElementById("celebrationOverlay")?.classList.contains("open"), { timeout: 10000 });
const tapsToFirstSet = taps;

// ---- S4: arrival, not an award -----------------------------------------
const s4 = await page.evaluate(() => {
  const o = document.getElementById("celebrationOverlay");
  return {
    text: o.innerText.replace(/\s+/g, " ").trim(),
    medals: o.querySelector("#celebrationMedals").children.length,
    open: [...document.querySelectorAll(".modal-overlay.open")].map((e) => e.id),
  };
});
check("S4: the first entry is answered at all", s4.text.includes("הרישום הראשון שלך נשמר"), s4.text.slice(0, 70));
// The load-bearing half of §5.2's tier A entry 1. With no history every set
// is trivially a personal best; saying so on day one is how a member learns
// the app's praise is noise, which is what the beginner persona concluded.
check("S4: it never claims a personal record", !s4.text.includes("שיא אישי"));
check("S4: no medal on entry one", s4.medals === 0, String(s4.medals));
check("S4: alone on screen", s4.open.length === 1, s4.open.join(", "));
await tap("#celebrationOverlay button[data-action='close-celebration']");
await page.waitForTimeout(500);

// ---- S5 was the cloud-backup consent card; this edition has no cloud ----
check("S5: no cloud-backup question is ever asked", await page.evaluate(() => !document.querySelector("[data-action^='backup-consent']")));
check("S6: install is still deferred, even with an entry on file", (await installShown(page)) === false);

// ---- §1.5: nothing deferred was silently deleted ------------------------
await openSettings(page);
const settings = await page.evaluate(() => {
  const body = document.getElementById("settingsBody");
  const actions = [...body.querySelectorAll("[data-action]")].map((e) => e.dataset.action);
  return {
    card: [...body.querySelectorAll(".settings-block-title")].some((t) => t.textContent.trim() === "עזרה"),
    tour: actions.includes("open-onboarding"),
    install: actions.includes("show-install-hint"),
    boxStart: actions.includes("edit-box-start-date"),
  };
});
check("§1.5: the עזרה card exists", settings.card);
check("§1.5: the explainer has a permanent home", settings.tour,
  "its defect was showing once, as a gate, with no way back");
check("§1.5: so does the install prompt", settings.install);
check("§1.5: so does the box-start date", settings.boxStart);

// It genuinely reopens — the one claim that makes demoting it honest.
await page.click("#settingsBody [data-action='open-onboarding']");
await page.waitForFunction(() => document.getElementById("onboardingOverlay").classList.contains("open"), { timeout: 5000 });
check("§1.5: the explainer really does reopen from Settings, after it has been seen", true);
await page.click("[data-action='close-onboarding']");
await page.waitForTimeout(300);

// ---- the headline number ------------------------------------------------
// 4: welcome primary, open picker, choose exercise, save. It was 5, because
// the explainer sat between the first two as a gate. This is the audit's own
// metric — the time-poor persona was told to imagine 90 seconds before his
// kid needed him — and it is asserted rather than reported because a number
// nobody checks is a number that creeps back.
// 3.2.0: 5. The connect-or-stay-offline choice after the welcome sheet is one tap ("להישאר בלי חיבור").
check("cold open to a saved first set costs 5 taps (the choice, 'אין לי', picker, movement, save)", tapsToFirstSet === 5, `${tapsToFirstSet} taps`);

check("no console errors across the whole first run", errors.length === 0, errors.join(" | "));

await browser.close();
await target.close();
console.log(failed ? "\nfirst-run-sequence: FAILED" : "\nfirst-run-sequence: all checks passed");
process.exit(failed ? 1 : 0);
