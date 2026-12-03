// Q-84: no-undef over every script the app loads. The scripts share one global scope (index.html loads them in
// order); a name one file uses from another is declared in SHARED below, by the file that defines it.
// test/no-undef.test.mjs runs this inside npm test and checks each SHARED name is still declared where it says.
// Dev only: functions/_middleware.js 404s top-level .mjs and /node_modules/.
import globals from "globals";
import { SHARED } from "./scripts/shared-globals.mjs";

const shared = Object.fromEntries(Object.values(SHARED).flat().map((n) => [n, "readonly"]));
export default [
  // noInlineConfig: a "// eslint-disable" comment in the app cannot silence this guard.
  { files: ["**/*.js"], linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "off" }, languageOptions: { ecmaVersion: 2022, sourceType: "script", globals: { ...globals.browser, ...shared } }, rules: { "no-undef": "error" } },
  { files: ["sw.js"], languageOptions: { globals: { ...globals.serviceworker } } },
];
