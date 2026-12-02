# index.html notes

Q-76 (2026-12-02): index.html's comments live here, not in the page. Half the page was comments (126 KB of
260 KB), and the browser parses all of it before the first paint (Lighthouse LCP). Each note is the comment as
it was, in page order, under the CSS selector or HTML tag that follows it; `line` is its line in index.html
before the move (git show <commit>^:index.html). Add new notes here, not in index.html
(test/index-comments.test.mjs keeps the page's own comments under 2 KB).

### `<script src="./frame-guard.js">`

HTML, line 5

> Security hunt round 8: hides the page and attempts to bust out if this
> document is ever loaded inside another page's frame (frame-ancestors is
> sent only as a real header, from _headers - see the comment above the
> CSP meta tag below). Loaded FIRST, ahead of theme-init.js, so it runs before anything
> else can render. See frame-guard.js for the full reasoning.

### `<script src="./theme-init.js">`

HTML, line 11

> Stamps data-theme (the choice) and data-scheme (the resolved light/dark the
> tokens read) on <html> before first paint.
> Must be a separate file, not an inline <script> — script-src 'self'
> below has no 'unsafe-inline'. Runs synchronously so there's no flash.

### `<meta http-equiv="Content-Security-Policy" content="   default-src 'self';   scr`

HTML, line 17

> Content Security Policy. Defence in depth: even if a string escape is ever
> missed, an injected <script> or a remote beacon has nowhere to go.
> 'unsafe-inline' appears in style-src only, for the inline style="" attributes
> used throughout the markup — there is no inline <script> anywhere.
>
> Fonts are self-hosted (./assets/fonts/, see the @font-face block below), so
> there is no third-party entry in font-src/style-src at all — the app makes
> zero network requests to any origin but its own.
> frame-ancestors / X-Frame-Options are spec-ignored in <meta> — browsers
> only honor them as real HTTP response headers (CSP3: "not supported inside
> a <meta> element"). Listing it below did nothing but log a console error
> on every start, so it was removed (audit 2026-11, finding 22).
> The real defence is the _headers file: Cloudflare Pages sends
> frame-ancestors 'none' and X-Frame-Options: DENY as response headers, and
> test/headers.test.mjs keeps that header CSP equal to this meta CSP plus
> frame-ancestors.
>
> Security hunt round 8: frame-guard.js (loaded first, before this meta tag is even
> parsed) is a client-side framebuster, a second layer behind those
> headers: window.top === window.self holds for every
> legitimate load (an installed PWA, an ordinary tab), so a script-level
> check costs nothing real and closes the gap this meta tag cannot. See
> that file for the live-confirmed exploit chain that motivated it.

### `<meta http-equiv="Content-Security-Policy" content="   default-src 'self';   scr`

HTML, line 42

> Everything this edition loads is its own file. No script, style, font
> or image comes from anywhere else, and the one connection allowed out is
> the anonymous usage count (src/usage.js) to the club's Supabase project,
> named here by its exact host - so an injected <script> has nowhere else
> to send anything.

### `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`

HTML, line 62

> Pinch-zoom is deliberately NOT blocked: user-scalable=no fails WCAG 1.4.4
> and modern iOS ignores it anyway. Accidental double-tap zoom is suppressed
> in app.js instead, which leaves intentional zoom working.

### `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`

HTML, line 65

> Q-69: no interactive-widget=resizes-content. It let the keyboard shrink the layout viewport, and on an
> installed iPhone the viewport could stay short after the keyboard closed (the tab bar raised over an empty
> band). app.js checkViewport puts a short viewport back; fields still scroll into view via visualViewport
> (keepFieldInView).

### `<link rel="preload" href="./assets/fonts/secularone-400-hebrew.woff2" as="font" type="font/woff2" crossorigin />`

HTML, line 76

> Q-56: the boot title's face (8 KB), so the first paint is not followed by a swap.

### `<link rel="preload" href="./assets/club-photos/add-stripe-wall.webp" as="image" type="image/webp" fetchpriority="high" />`

HTML, line 78

> Q-56: the splash photo is the first paint's largest element; fetch it before the scripts. type= limits it to
> engines that take WebP, which are the ones the @supports rule gives it to.

### `@font-face`

CSS, line 85

> Self-hosted fonts. Each weight ships as two subset files (latin + hebrew)
> so the browser only downloads what a given piece of text needs — the
> unicode-range values are copied verbatim from Google's own CSS2 API
> response for these families/weights. No network dependency, no SRI
> problem, works fully offline once precached (see ASSETS in sw.js).
>
> UX audit, defect 2 - WHY EVERY STACK BELOW NAMES 'Rubik' BEFORE THE
> GENERIC. 'Anton' and 'JetBrains Mono' ship as LATIN-ONLY subsets (see
> assets/fonts/: anton-400-latin.woff2, jbmono-*-latin.woff2 - there is
> no Hebrew cut of either family here), and their unicode-range above
> says so honestly. A Hebrew codepoint therefore never matches them and
> falls through to the NEXT family in the stack. With the old
> `'Anton',sans-serif` that next family was the GENERIC - measured
> identical to plain sans-serif on the Hebrew word "אימונים" (93.7px) -
> so in a Hebrew-first app the brand display face rendered only the
> English strings, and every Hebrew heading silently degraded to
> whatever the device happened to have. Rubik ships with a full Hebrew
> cut (rubik-*-hebrew.woff2), so naming it BETWEEN the Latin-only face
> and the generic routes Hebrew back to the app's own typeface while
> leaving Latin untouched: unicode-range still hands "WOD"/digits to
> Anton/JetBrains Mono exactly as before. Any future Latin-only face
> added here needs the same 'Rubik' step.
>
> SINCE 4.8.0 the display stacks name 'Secular One' before 'Rubik' - a
> Hebrew display cut, so a Hebrew heading gets a display face instead of
> the body face. Rubik STAYS in every stack behind it: it is still what
> catches anything neither Latin-only Anton nor Hebrew-only Secular One
> covers, which is exactly the fall-through this comment exists to protect.

### `@font-face`

CSS, line 124

> THE HEBREW HALF OF THE DISPLAY PAIRING. Anton is Latin-only, so under
> the stack documented above every Hebrew heading fell through to Rubik -
> the BODY face. That kept Hebrew headings on-brand (the defect-2 fix) but
> left them with no voice of their own: in a Hebrew-first app, the display
> typeface effectively only ever styled the English words. Secular One is a
> Hebrew geometric display with a real 400 cut; slotted BETWEEN the
> Latin-only face and Rubik, unicode-range routes Latin to Anton, Hebrew to
> Secular One, and anything neither covers still lands on Rubik exactly as
> before. Same self-hosted, offline-precached treatment as every other face
> here - font-src is 'self' and stays that way. 7.9 KB.

### `:root`

CSS, line 138

> THE ONE TOKEN SOURCE. Every color the app draws is defined here, once per
> scheme: bare :root is light, :root[data-scheme="dark"] is dark. Nothing
> outside this block names a color: CSS and JS use var(--...) only, and
> test/design-tokens-guard.test.mjs fails on a color literal anywhere else.
>
> data-scheme is the RESOLVED scheme, always stamped: theme-init.js before
> first paint and applyThemePref() after, from the member's choice
> (data-theme: light, dark, or absent for "auto") and, for auto, the OS
> setting. Dark used to be written twice, once under prefers-color-scheme
> for auto and once under data-theme="dark", and the two copies drifted.
> With one resolved attribute there is one copy. theme-init.js still
> defaults to dark, so members keep today's look.

### `:root`

CSS, line 150

> Primitives: every raw color value the app uses, named by value. Everything
> outside this block reaches them through the semantic tokens below or var(--p-*).

### `--yellow:#B07E12`

CSS, line 302

> --brass darkened from #A6702E (measured 4.22:1 on --surface, 3.86:1 on
> --bg - below the 4.5:1 AA floor for normal text) to #956529
> (5.03:1 / 4.61:1) since it's used at 13-14px bold for PR/1RM figures
> and leaderboard/badge/priority text - real numeric data, not
> decoration. Darkened again to this value after an invite-tab axe
> pass caught .chip-btn.selected specifically: #956529 measured
> 4.35:1 on --surface2 (#E9EFF8, a background that first pass never
> happened to check) - just under the floor. #8a5d25 clears it
> (4.95:1 on --surface2, 5.72:1 on --surface, both improved, since
> darkening a color only ever helps its contrast against something
> lighter). Dark-theme --brass already clears AA and is untouched.

### `--energy:#E85D3D`

CSS, line 315

> Direction 06 "Club Balance" handoff (README1.md): light --energy moves
> to the same coral the dark theme already ships (#E85D3D) instead of
> its own darker rust tone, so the primary accent is one color across
> both themes rather than two. Safe: --energy-text (below) is an
> independently-tuned token, not derived from --energy, so every small-
> text use already routes around this fill and keeps its own measured
> contrast (5.94:1/5.44:1 vs surface/bg) regardless of what the fill
> itself is. As a fill/border (not text), #E85D3D still clears the
> 3:1 graphical-object floor against white (3.46:1).

### `--avatar-ink:#ffffff`

CSS, line 325

> Text over an AVATAR_PALETTE swatch (app.js). White reads fine
> against every swatch in this theme (measured contrast 4.2-6.7:1) but
> collapses in the dark theme below, where several swatches lighten -
> --brass measured 1.79:1 against white there. One ink per theme,
> matching how .chip-btn.primary/.save-btn already pair a colored
> background with a fixed ink rather than always white.

### `--shadow-card: 0 1px 0 rgba(255,255,255,.6) inset, 0 10px 20px -14px rgba(28,37,54,.16)`

CSS, line 335

> Card elevation: a light rim highlight plus a soft, low-contrast drop —
> tuned per theme since a shadow strong enough to read on a dark surface
> would look like a smudge on white.

### `--shadow-sm: 0 1px 3px rgba(30,41,71,.10)`

CSS, line 339

> Elevation for small active-state affordances (active sub-tab, active
> Rx/Scaled chip) — distinct from --shadow-card's card-level treatment.

### `--text-scale: 1.2`

CSS, line 342

> "Large text" magnitude. Was silently dropped to a hardcoded zoom:1.12
> with the property removed entirely - scripts/browser-check/text-
> scale.mjs's own comment ("large is 1.2x") is leftover evidence the
> intended value was always 1.2, matching the other app's reference
> value; restored here rather than keeping the smaller regressed one.

### `--bottom-nav-reserve: 200px`

CSS, line 348

> How much bottom room #app reserves for the fixed bottom stack
> (#bottomNavWrap). One token instead of the same literal retyped in
> every rule that has to clear that stack, so the save button and the
> tab bar can never end up cleared by one rule and not another.
> --install-dock-reserve is the EXTRA room the install/iOS dock needs
> on top of it while it is showing (see .install-dock below). That one
> is a deliberate slight over-reserve - the dock measures ~163px and
> its copy could grow - because over-reserving only adds harmless
> scroll room at the very bottom, while under-reserving would put real
> content back behind the dock.

### `--energy-text:#AD4023`

CSS, line 360

> Launch-readiness audit, A5 (axe). --energy and --red are ACCENT
> colours, tuned for fills, borders and the active-tab tint. Used as
> small TEXT they fell below WCAG AA 4.5:1 - the active bottom-tab
> label measured 3.53:1 (light) and 3.88:1 (dark), and the
> delete-account link 3.57:1 in dark. These two tokens exist so text
> can meet contrast without shifting the brand accent everywhere it
> is used as a fill (lightening --red itself would have broken the
> white-on-red badge, which is why they are separate).

### `--on-energy:var(--p-1a0d08)`

CSS, line 369

> Audit 2026-11, finding 15. Ink ON an --energy fill (selected calendar
> day, primary backup button, "new" badge): white there was 3.46:1 in
> light; this dark ink is 5.49:1 in both schemes. --danger-text is the
> destructive chip's text: dark --red-text (#FF7869) measured 4.12:1 on
> the settings card, #FF9488 is 4.98:1 and the same red family.

### `--fs-caption:.6875rem`

CSS, line 375

> Q-44 (owner approved 2026-11-18): one scale for type, space, buttons and tap targets. Type is in rem so
> iOS Dynamic Type (html's -apple-system-body below) moves it; six steps, 12/14/16/18/22/30 at 16px.

### `--btn-primary-bg:var(--energy)`

CSS, line 380

> Q-53b: ONE primary button. .save-btn, .chip-btn.primary, the scene save bar and the רישום pick button all
> read these; solid --energy at full strength (a translucent fill read as disabled).

### `--seg-selected-bg:var(--p-d92f2b)`

CSS, line 384

> Q-61: the selected option of every segmented control. --p-d92f2b (the strong coral), not --energy:
> white on --energy is 3.3:1, white on this is 4.8:1.

### `--btn-secondary-bg:transparent`

CSS, line 387

> Q-62: the one secondary button (an outline): what a screen offers next to its single filled primary.

### `:root`

CSS, line 406

> ---- Immersive club scene layer (2026-09-08 handoff) ------------------
> Full-bleed real-photo page backgrounds for the primary tabs, per
> IMPLEMENTATION_SPEC.md. --club-coral is deliberately an ALIAS for the
> existing --energy token rather than the spec's own literal #f0443e:
> --energy is already this app's one coral across every button/active-tab/
> badge shipped today, and shipping a second, slightly different red
> alongside it would read as two competing accents rather than one system
> - exactly what "keep the existing token names where they already serve
> the same purpose" (IMPLEMENTATION_SPEC.md §4) asks for. Every other
> --club-* token below is genuinely new: the immersive sheet is deliberately
> a "cream/paper" surface distinct from the app's own --surface/--chalk, and
> --club-navy/-navy-2 are for the photo scrim, darker than --bg needs to be
> for an ordinary card surface.

### `--scene-sheet-overlap: 16px`

CSS, line 432

> 16px, not the spec sample's 42px: measured against a real 390x844 and
> 430x932 render, 42px overlap against this app's real
> --scene-photo-height put the sheet at 39.0-39.5% of viewport height -
> inside VISUAL_QA_PROTOCOL.md's 42%±3% band only at its very edge.
> 16px centers both viewports at 41.6-42.3%.

### `:root`

CSS, line 456

> The browser bar color (meta theme-color), read by syncThemeColorMeta(): a meta tag cannot hold var().

### `h1, h2, h3`

CSS, line 462

> Headings carry no visual weight of their own here - every size/weight/
> color/margin is set by the existing class on the same element
> (.page-title, .ach-section-title, ...). Without this, the UA default
> h1/h2 margin (roughly 0.67em/0.83em on all four sides) would still
> apply on top of those classes' own margin-bottom-only rules, adding
> unwanted top/side spacing wherever a div/span became a real heading.

### `html`

CSS, line 469

> No overflow-x:hidden here (removed post-e421b48) - per the CSS overflow
> spec, a non-visible overflow-x with overflow-y left unset forces
> overflow-y's used value to auto on the SAME element, and since html and
> body sit directly in .desktop-sidebar's ancestor chain, that silently
> turned one of them into a "scroll container" position:sticky resolves
> against instead of the real viewport - body never actually scrolls
> itself (nothing caps its height), so the sidebar just tracked scrollY
> in lockstep like static/relative positioning, confirmed live via
> scrollTo() + getBoundingClientRect(). #app already clips its own
> content (below) and is a sibling of .desktop-sidebar, not an ancestor,
> so it was never part of this bug and needs no change; .app-shell must
> NOT get its own overflow-x:hidden either for the same reason #app is
> safe and html/body were not - .app-shell is .desktop-sidebar's direct
> parent, so hiding overflow there would reintroduce the identical bug
> one level down. scripts/browser-check/desktop-layout.mjs now asserts
> the sidebar's top stays fixed across a real scroll, and
> text-scale.mjs's existing "no horizontal overflow" check (unaffected
> by this removal) still guards against anything actually bleeding past
> the viewport.

### `html`

CSS, line 488

> Q-44: iOS Dynamic Type. The shorthand sets html's size from the system text size; the family is set again.

### `html`

CSS, line 490

> Q-54: a control scrolled into view (Tab, find-in-page, a focused field) is not left under the fixed bottom bar,
> the install dock or the header.

### `html`

CSS, line 492

> Q-54: only while a keyboard focus ring shows, so a tap's own scrollIntoView (the pick) lands where it did.

### `html`

CSS, line 493

> Q-63 P0: the bottom padding always applies (only the top one moved the pick's scroll): a control scrolled into
> view by a tap, find or the keyboard lands above the fixed bars.

### `html,body`

CSS, line 498

> Q-52: pinch-zoom is allowed (touch-action:pan-y on the page blocked it, WCAG 1.4.4). The double-tap zoom
> is turned off only on the controls (manipulation keeps pinch and taps fast), not on the page.

### `body`

CSS, line 502

> svh, not dvh: reported live as "the screen vibrates when you switch
> tabs" - the switch-tab handler (app.js) resets scroll to top on every
> switch, and on a real mobile browser, scrolling to the top is exactly
> the gesture that re-expands a collapsed address bar. dvh tracks that
> address-bar animation frame by frame, so anything sized against it
> visibly resizes in real time for the ~200-300ms the chrome takes to
> animate - a genuine reflow, not a perception issue (confirmed no
> abnormal layout-shift entries in headless Chromium, which has no
> browser chrome to animate and so cannot reproduce this by itself).
> svh is the viewport at its smallest (chrome fully expanded) and does
> not change as the chrome animates, at the cost of some empty space
> underneath when the chrome is actually hidden - a fixed, small trade
> against a live, visible jank on every single tab switch.

### `.mono`

CSS, line 521

> 'Rubik' before the generic for the same reason as .save-btn/.page-title
> (see the @font-face block's comment). .mono is not digits-only:
> entrySummary()/ladderRoundSummary() render strings like `100 ק״ג × 5`
> through it, so the Hebrew unit label was landing on the device's
> default monospace while the digits used JetBrains Mono.

### `#app`

CSS, line 535

> max(env(...), 28px): some Android WebView/Chrome combinations report
> safe-area-inset-top as 0 on an installed (standalone) PWA even though
> the status bar still overlays the page — without a floor, .brand-stripe
> (the first thing in #app, with a busy diagonal pattern, not a plain
> background) creeps up under the real status bar icons. 28px covers a
> typical Android status bar; a device that reports a real, larger inset
> (e.g. an iPhone notch) still gets that larger value via max().

### `#app`

CSS, line 542

> Bottom padding cleared to 200px (matching Noam) now that #bottomNavWrap
> is a persistent fixed element again (COMM-327) - the save button and
> the tab bar can both be on screen together (Add/WOD-log tabs), and
> 100px only cleared one of them. The literal now lives in
> --bottom-nav-reserve so the install dock's rule below can add to it
> without restating it.

### `body[data-scene] #app`

CSS, line 549

> Immersive scene pages own their own top clearance (.scene-page__intro's
> inset-block-start already accounts for safe-area) - #app's ordinary
> 48px-ish top padding would otherwise inset the photo from the true
> viewport top edge, failing VISUAL_QA_PROTOCOL.md test 1 ("does the
> photo touch the top, left and right edges"). Horizontal padding stays:
> .scene-page's own -16px margin (below) handles that bleed instead, so
> removing it here too would double-compensate.

### `body::before`

CSS, line 557

> #app's top padding above only protects the document at scroll offset 0.
> With viewport-fit=cover and apple-mobile-web-app-status-bar-style
> black-translucent, an installed PWA paints UNDER a transparent status
> bar at EVERY scroll offset - so once the page is scrolled, whatever
> section header happens to sit in that top strip renders behind the
> clock and battery glyphs. This scrim keeps the strip opaque no matter
> where the page is scrolled to. Height resolves to 0 in an ordinary
> browser tab (no inset reported, nothing overlaying), so it only ever
> costs anything where the overlay is real; the 28px floor is applied
> only when actually installed, for the same Android WebView case the
> comment above describes. z-index sits above page content but below
> .modal-overlay (50) and #updateBanner (60), which cover it on purpose.

### `.tabbar`

CSS, line 576

> Fixed bottom nav for the 4 main (offline training-log) tabs - one tap
> to switch, always visible. Community stays hamburger-only (see
> #navMenuBtn/renderNavRows' "other" filter) since it needs a full-page
> sub-nav of its own once signed in, not a single tap target - this is a
> deliberate mix, not a full port of Noam's all-5-tabs-gone design.
> Shares #bottomNavWrap with .bottom-bar (the save button) - see that
> wrapper's own comment in index.html for why both live inside ONE fixed
> element rather than each computing its own safe-area offset. Flush to
> the true bottom edge, not a floating pill inset from it - the safe-area
> inset is this bar's OWN bottom padding.

### `.tabbar`

CSS, line 586

> Q-46: four tab names (the tour's) must fit at 200% text, where the bar is about 188 CSS px wide. The label
> size follows the bar's own width (container query): 12px from a 375px bar up, never under 10px.

### `.tabbtn > span:last-child`

CSS, line 589

> Q-62: a tab label is never smaller than --fs-1 (it was clamp(10px, 3.2cqi, 12px): 10px on a 320px phone, and px,
> so iOS text size never moved it). Five labels at --fs-1 need about 17rem; when the bar is narrower than that
> (large text) the labels are hidden visually, read by screen readers as before, and the icons grow.

### `.tabbtn`

CSS, line 599

> font-size raised from 10.5px (UX audit, defect 3): this labels the
> app's primary navigation and it was the smallest text in the whole
> product. 12px rather than the 14px content floor - up to six tabs
> share a 390px bar, so the longest label ("התקדמות") has about 56px to
> live in and .tabbtn is white-space:nowrap, where 14px overflows the
> segment. The 44px touch target the accessibility-floor test pins (see
> test/audit-ux-fixes.test.mjs) is untouched.

### `.tabbtn.active::before`

CSS, line 608

> A short energy-colored cap above the active tab: the tinted background
> alone reads as "slightly different" at a glance mid-workout, which is
> exactly when this bar has to answer "where am I?" without being studied.

### `.exercise-select.pick-hero`

CSS, line 615

> ---- The log screen's primary action --------------------------------
> `מה עשינו היום?` is the one thing the whole app is for, and until an
> exercise is chosen nothing else on the screen can be done at all. It
> used to render as a plain .exercise-select, i.e. the same flat box as
> the tour offer stacked directly beneath it, so the screen had no
> primary at a glance. Same button, same tap, same copy - it just looks
> like the thing to press now.
> Applied ONLY while nothing is chosen (app.js adds the class): once an
> exercise IS picked, this row becomes a status line and the orange save
> button at the bottom of the screen is the primary. Two energy-coloured
> blocks competing for "press me" would be worse than none.
> The striped spine is the brand's own hazard motif - the same --stripe
> .brand-stripe and .pr-flash already use - on the leading edge, so this
> reads as this app's card rather than a generically tinted button.

### `.exercise-select.pick-hero`

CSS, line 632

> Q-49: at large text the title and its button stack instead of the title running out of the card.

### `.pick-hero-cta`

CSS, line 635

> --energy-text, not --energy: this is small bold TEXT, which is exactly
> the case the --energy-text token exists for (see its comment above).
> The 8% tint behind it is not a taste call either - at the 15% this
> started on, --energy-text measured 4.50:1 in the dark theme and
> scripts/browser-check/a11y-axe-scan.mjs failed it as a serious
> contrast violation. 8% measures 4.87:1 dark / 5.36:1 light, which
> leaves room for the token to be nudged later without silently
> dropping under the floor. The border carries the accent instead.

### `.pick-hero-cta`

CSS, line 643

> Q-53b: בחירת תרגיל is the screen's primary button: full width, 52px, solid (was a small outlined chip).

### `.empty-state`

CSS, line 647

> The day's own log when it is empty. Deliberately slimmer and quieter
> than .log-empty above, because on a first run BOTH render at once and
> they answer two different questions - "what goes in the card above"
> and "what has been logged today". Two identical blocks would just read
> as the screen having failed twice.

### `.empty-state`

CSS, line 652

> Q-53b: ONE empty state (app.js emptyStateHtml): a dashed box, optional icon, quiet text. .day-empty and .empty
> stay as names on it (tests and checks read them) and carry no look of their own.

### `.stat-hero`

CSS, line 659

> COMM-343: the log screen's own est-1RM/best-hold/last-session cards get
> a slightly heavier accent than a plain .stat-card elsewhere (progress/
> history) - they're the reason this screen exists, not incidental data.

### `.pr-flash-value`

CSS, line 668

> Q-62: reward moments, short and calm. The PR badge names the value in display size; a just-saved set's row
> tints green once. The global prefers-reduced-motion rule switches both animations off.

### `.plate::after`

CSS, line 679

> A metallic sheen layered over each plate's own weight-tier color (set
> inline per plate by renderBarbell()) via a pseudo-element rather than a
> background-image on .plate itself — an inline style="background:..."
> always wins the cascade for that property and would blank out any
> background-image set here, silently losing the real color coding.

### `.bar-center`

CSS, line 687

> background:var(--surface), not --surface2: found in the same
> light-theme axe pass - --brass was measured and darkened against
> --surface/--bg specifically (see its own :root comment, 5.03:1/4.61:1),
> never against --surface2, which reads slightly lighter/bluer in light
> theme and measured 4.35:1 here - just under the 4.5:1 floor.

### `.log-row [data-action="edit-entry"], .log-row [data-action="delete-entry"]`

CSS, line 705

> UX audit, defect 3 - THE MOST DANGEROUS PAIR IN THE APP. A logged
> entry's edit and delete icons measured 23x26 CSS px and sat flush
> against each other, so the miss-tap for "edit this set" is "delete
> this set" - a destructive, unconfirmed action - on a screen used with
> chalky hands mid-workout. app.js renders both with an inline
> `padding:4px`, which an author-stylesheet padding cannot beat, so the
> hit area comes from min-width/min-height instead (they compose with
> the inline padding rather than fight it) and the glyph is re-centred
> inside the larger box. The extra margin between them is on top of the
> row's own flex gap, so the two 44px boxes never touch: a tap that
> misses edit lands on nothing, not on delete.
> Scoped to .log-row on purpose. The identical data-action pair also
> renders inside the live ladder/superset chips (a 12px ✕ inside a small
> inline pill on the log screen), where a 44px box would break the pill
> layout outright - that one is left for a markup change in app.js.

### `.scene-page`

CSS, line 731

> ==== Immersive scene primitives (IMPLEMENTATION_SPEC.md §3, §5) ======
> .scene-page is the outer wrapper each scene-mapped render function
> returns in place of renderTabHeader()+content. Photo stays UNDER the
> opaque sheet across the whole page, never cropped into a component -
> .scene-page__media is inset:0 on .scene-page itself (position:relative,
> isolation:isolate makes it the containing block for the z-index:-3/-2
> layers below).
> The sheet itself follows the user's real light/dark theme (see the
> .scene-sheet rule below) - an earlier pass fixed it to a per-page tone
> instead (Add always cream, Calendar/Progress always navy, regardless
> of theme), reasoned from design-reference.jpg's own screenshots, but a
> member using dark theme actually hit a blinding white summary card,
> which is exactly the "no page stuck in one theme" behavior this app's
> other rules already forbid. Corrected; see .scene-sheet's own comment.
> The scrim depth and shadow also still answer the user's theme
> (IMPLEMENTATION_SPEC.md §9's "dark theme receives a slightly deeper
> scrim"), via the --scene-shadow token already defined per-theme above.

### `.scene-page`

CSS, line 748

> -16px, not var(--scene-inline): #app's own horizontal padding
> (index.html #app rule) is a fixed 16px at every mobile width, while
> --scene-inline grows past 16px starting around a 415px-wide viewport
> (clamp(16px,4.6vw,24px)) - bleeding by the responsive token would
> overshoot the true viewport edge and create exactly the horizontal
> overflow every acceptance list here forbids.

### `.scene-page__media`

CSS, line 755

> Full-page media remains behind the reading surface. The background's
> visible architectural crop is viewport-sized; its navy base continues
> beneath the opaque sheet without tying the crop to the number of rows.

### `.scene-page--history`

CSS, line 760

> 32% vertical, not the default "center top": the source photo's
> recognizable content (stripe wall, blue pillars, rowers) sits in a
> band roughly 20-55% down the original frame - "top" showed ceiling
> vents on a real render, checked by viewing the source file directly
> rather than assumed from the filename.

### `.scene-page--history`

CSS, line 765

> The training-log edition ships only photographs with no people in them:
> the calendar and the workouts library reuse the plates and rings shots.

### `.scene-page--progress`

CSS, line 768

> center 18%: keeps the rings + rig crossbar in frame (checked against
> the source file - they sit roughly 10-55% down) instead of the ceiling
> AC units at the very top.

### `@supports (background-image: image-set(url('./x.webp') type('image/webp')))`

CSS, line 775

> Q-56: WebP (about 45% smaller) where image-set() with type() is understood (Safari 17+, Chrome, Firefox);
> the JPEG above stays for older engines. The @supports keeps an engine that cannot parse it on the JPEG,
> instead of an invalid custom property that would leave no photo at all.

### `.scene-page__intro`

CSS, line 790

> 34svh, not a fixed px: user redline measured the title landing at
> 10-18% of viewport height (too close under the header, causing the
> collision this whole block was rewritten to fix) against a target of
> 34-38%. svh keyed to the viewport, not a flat px offset, so it holds
> that percentage at both 390x844 and 430x932 rather than needing a
> second, viewport-specific override. The safe-area/64px floor only
> matters on a device with a very short viewport, where 34svh alone
> could land inside the header's own 64px band.

### `.boot-splash`

CSS, line 802

> Q-56: the boot splash. The רישום photo full screen under a navy scrim, the title and the status line; the
> real screen paints the same photo over the same ground, so nothing jumps.

### `.boot-splash`

CSS, line 804

> Q-56: the boot splash. The רישום photo at the top (its own size, as on the real screen: a full-screen picture
> does not count as content), the title on it, the status line below on navy.

### `body[data-scene] .scene-page:not(.scene-page--compact) > .scene-page__intro`

CSS, line 812

> Q-63: at large text a two-line scene title ran under the sheet (32-116px at 200%): the intro was pinned from
> the top and grew down. It is anchored at its foot, just above the sheet, and grows up; the title is capped at
> 12vw so it stays one line on a phone. The compact רישום header and the welcome sheet keep their own rules.

### `.scene-page__intro`

CSS, line 819

> Q-53: a scrim behind the photo titles, so white text keeps 4.5:1 over any part of the photo (white text on
> the 72% navy core measures above 7:1 even over a white pixel).

### `.scene-page__intro::before`

CSS, line 822

> Q-62: a band across the whole photo, rising from the sheet, not a radial blob that read as a grey patch.

### `.scene-sheet`

CSS, line 824

> svh, not dvh - see body's own comment above for why: this is the rule
> that actually caused the reported vibration, since every scene screen
> (Add/History/Progress/Library/Community) hits it on every tab switch.

### `.scene-sheet`

CSS, line 828

> CORRECTED (user report, live app): the sheet used to carry a per-PAGE
> tone (Add always cream, Calendar/Progress/Community always navy)
> fixed regardless of the device's light/dark theme - reasoned from
> design-reference.jpg showing those colors in its own screenshots, but
> wrong in practice: a member with the app set to dark theme got a
> blinding white "workout summary" card, which is exactly the "no page
> in one theme only" behavior CLAUDE.md's non-negotiables already forbid
> (this sheet WAS a page stuck in one theme). Every scene sheet now
> follows the app's real theme like every other themed surface - light
> theme reuses the proven light token set below, dark theme reuses the
> proven dark set, both already axe-verified (see the retained values
> below, unchanged from the tone-based version - only which one applies
> changed). background: rgba(...) as a literal property, not routed
> through --surface, is unchanged too - the user's redline gives the
> outer sheet its own 2-4% see-through tint for depth, and letting
> --surface itself go translucent would stack an uncontrolled second
> transparency layer onto every nested card (.chart-card, .stat-card,
> bar-weight buttons...), which IMPLEMENTATION_SPEC.md §6 and the
> redline's item 6 both explicitly forbid and would make their
> already-verified AA contrast numbers meaningless.

### `body[data-scene] #app`

CSS, line 859

> Header/brand-stripe become a transparent overlay riding on top of the
> photo, instead of taking flow space above #content - body[data-scene]
> is stamped by render() (app.js) from PAGE_SCENES, one attribute driving
> every immersive page's chrome instead of a class fork per page.
> body-scoped, not #app-scoped: #bottomNavWrap (the fixed save-bar + tab
> bar) is a DOM sibling of #app, not a descendant - confirmed by reading
> the actual markup - so only an ancestor both share (body) can drive
> both the header treatment and the bottom bar from one attribute.

### `body[data-scene] #app`

CSS, line 867

> Rebuilt as a strict 3-column grid (2026-09-08, user redline) after the
> first pass's flex layout let #navMenuBtn/the logo/#notificationsBellBtn
> collide with #userGreeting/#dateLabel - both were absolutely positioned
> into the same 0-90px band with nothing arbitrating between them.
> display:contents on the header's own first child (the existing
> `<div class="flex items-center gap-8">` wrapping menu/logo/bell/medals)
> promotes its children to be direct grid items of .header itself,
> in their existing DOM order - in a dir="rtl" document that auto-places
> as menu→column 1 (visually RIGHT), logo→column 2 (center), the rest→
> visually LEFT, exactly the required geometry, with no explicit
> grid-column overrides needed for menu/logo. The header's SECOND child
> (the userGreeting/dateLabel/achievements-link block) is hidden, not
> deleted - its ids stay in the DOM exactly once, satisfying
> SCREEN_ACCEPTANCE.md's "preserved IDs remain present exactly once" -
> the scene's own title/subtitle in .scene-page__intro is what carries
> that information on scene pages instead.
> A 5th column (44px 1fr 44px 8px 44px) was added for #medalsBtn - a
> plain 4th `44px` column would butt it flush against #notificationsBellBtn
> with zero gap between two REAL (not the ::after-expanded invisible kind
> further down) 44px boxes; the empty spacer column reproduces the same
> 8px rhythm the base (non-scene) flex header already uses via gap-8.

### `body[data-scene] #app`

CSS, line 888

> position:relative on #app itself: without it, .header's position:
> absolute below resolves its containing block to the next positioned
> ancestor UP the tree - which at mobile widths happens to still be
> exactly the viewport (#app is full-width there, so the difference is
> invisible), but at the 900px+ desktop tier #app is a capped, centered
> 560px column and the viewport is not - .header measured spanning the
> full 1440px browser width instead of the app column, confirmed live,
> not assumed. Scoped to scene pages only, not the base #app rule, to
> keep this from touching every other screen's layout.

### `background:linear-gradient(to bottom, var(--p-081523-a72) 0%, var(--p-081523-a32) 70%, transparent 100%)`

CSS, line 902

> Q-53: the white logo stays readable over a white part of the photo (the רישום stripes, light mode).

### `body[data-scene] .header-logo`

CSS, line 907

> grid-column pinned explicitly on logo/bell, not left to auto-placement:
> #navMenuBtn is display:none at the existing 900px+ desktop tier (the
> sidebar replaces it) - grid auto-placement then compacts the two
> remaining items into columns 1-2 instead of 2-3, since a display:none
> element is skipped entirely rather than leaving its column empty.
> Measured live: the logo landed near the wrong edge at 1440px before
> this. Explicit columns make the header correct whether the menu
> button is present (mobile) or not (desktop).

### `body[data-scene] .header #navMenuBtn,   body[data-scene] .header #medalsBtn,   body[data-scene] .header #notificationsBellBtn`

CSS, line 919

> 44x44 icon targets, frosted-glass fill per the redline's exact values.
> @supports fallback keeps a flat-opaque background on engines without
> backdrop-filter, so contrast never depends on the effect being
> available - same reasoning as the first blur pass, values updated.

### `body[data-scene] main`

CSS, line 936

> position:relative only, no z-index: a z-index here (as originally
> shipped) makes position:relative create a real stacking context for
> main as a whole - header (z-index:20) and #bottomNavWrap (z-index:30)
> are main's SIBLINGS under #app, so main's own stacking level (1) is
> what they compare against, not the z-index:50 any dialog rendered
> into #content (main's child) carries. That traps every dialog's
> backdrop below the persistent chrome near the top/bottom edges on
> scene pages - confirmed live, QA-agent-flagged. Dropping z-index
> removes the stacking context (position:relative alone never creates
> one), so a dialog's own z-index is compared directly against the
> header/bottom-nav instead of being capped at main's level; nothing
> else relies on this rule; .scene-page's own isolation:isolate/
> .scene-sheet's own z-index:1 already handle the scene photo/scrim
> layering this was seemingly meant for.

### `body[data-scene] .tabbar`

CSS, line 951

> Bottom nav: dark grounded continuation of the scene, not the ordinary
> light .tabbar - only while a scene page is active, so non-immersive
> screens (Settings, Manage, dialogs) keep the existing light bar.
> Explicit height (spec: "68px plus safe-area"): .tabbar's own padding-
> driven auto height measured 76px, 8px over tolerance.

### `body[data-scene] .tabbar`

CSS, line 956

> height, not the base rule's padding-driven auto height: the base
> .tabbar's own bottom padding already carries the safe-area inset
> (calc(env(safe-area-inset-bottom,0px) + 8px)) and must not be
> overridden wholesale here or the safe-area clearance breaks along with
> it - only the vertical measure changes, via height + centering, so
> content that's taller than 68px centers and clips gracefully instead
> of silently losing its bottom safe-area padding.

### `body[data-scene] .tabbar`

CSS, line 963

> Blur here too, opacity trimmed from .96 to .88: still reads as a solid
> grounded bar (IMPLEMENTATION_SPEC.md §6 - "not a floating pill"), the
> blur+slight see-through just keeps it visually part of the same photo
> environment instead of a flat color band bolted on at the bottom.

### `body[data-scene] .tabbar`

CSS, line 967

> .72 is the redline's literal value; measured by axe against a real
> bright-photo frame (light theme, Add scene) it let too much of the
> photo's own brightness through - the active coral label dropped to
> 2.12:1 and even the .68-opacity white inactive labels dropped to
> 4.42:1, both under the 4.5:1 floor IMPLEMENTATION_SPEC.md's own §7
> requires. .85 is the lowest opacity that measured clean across every
> scene/theme combination tested; still visibly more transparent/glassy
> than the first pass's .94.

### `#bottomTabBar`

CSS, line 979

> Q-65 (owner, installed iPhone, 3.21.0): the bar was ~58pt taller on רישום than on התקדמות, with an empty dark
> band under the labels. Not reproducible in Chromium (102px = 68 + 34 on every tab, with the safe area, standalone
> and iOS text sizes emulated), so the cause is a WebKit layout difference. The bar's size is therefore fixed here,
> by id, for every tab and screen: exactly 68px plus the safe area, never taller (max-height, overflow:hidden), and
> the safe area is padding, so the icons and labels centre in the 68px above the home indicator.

### `body[data-scene] .tabbtn.active`

CSS, line 986

> color:#FF8F6B, not --club-coral(=--energy, #E85D3D) directly: same
> fill-vs-text-token issue fixed twice already this session
> (.format-chip.active, .rx-btn.active-type) - a fill-tuned color used
> directly as text fails AA. This bar sits over the photo/scrim, not a
> tone-scoped sheet, so neither --energy-text variant is right either
> (light theme's is a DARK ink, meant for light surfaces - wrong
> direction against a dark bar); a fixed bright coral close to dark
> theme's own --energy-text is what actually measures safe here,
> regardless of the user's theme choice.

### `body[data-scene] #bottomBar .save-btn`

CSS, line 997

> Save action (spec: 52px height; current .save-btn's own padding/font
> yields 62px, 10px over tolerance) - scoped to the scene bottom bar only,
> .save-btn elsewhere (dialogs, forms) is untouched.

### `#bottomNavWrap`

CSS, line 1001

> REMOVED (reported live: "the box where you put your exercise jumps").
> This animation was meant to play once, entering a scene tab. It
> actually replayed on every single re-render within the SAME tab -
> render() rebuilds #content's innerHTML wholesale on nearly every
> interaction (typing a weight, tapping a stepper, anything), so the
> browser saw a "new" .scene-sheet matching this selector each time
> and restarted the 12px-translateY + fade from scratch - a visible
> jump on the most frequently-interacted-with element on the screen,
> not a one-time entrance. No state exists today to distinguish "just
> switched into this tab" from "re-rendered within it", so removed
> rather than half-fixed.

### `#bottomNavWrap`

CSS, line 1012

> The save button and the tab bar are ONE fixed-position wrapper
> (#bottomNavWrap, index.html), not two independently-fixed elements -
> each computing its own `bottom` offset from env(safe-area-inset-bottom)
> independently left a floating gap of page content showing underneath
> on a device reporting a large inset (Noam's CHANGES.md has the real-
> device repro). Nesting both inside one wrapper and applying the
> safe-area inset exactly once, as .tabbar's own bottom padding, removes
> the whole class of bug regardless of how large the inset is.
>
> UX audit, defect 1: the two install banners are members of this same
> wrapper now, for exactly the same reason - see .install-dock below.

### `@media (display-mode: standalone) and (max-width: 899px)`

CSS, line 1024

> Q-77: the installed app on a phone no longer hangs its tab bar off the layout viewport's bottom. iOS
> standalone leaves that viewport short after the keyboard or a resume (Q-65/67/69), and anything with bottom:0
> rose with it over an empty band. Here the document never scrolls (#appShell is the scroller) and the bottom
> wrapper is a full-screen box anchored at the TOP, 100lvh tall (100vh where lvh is unknown), with its children
> packed to its end: a short layout viewport cannot move it. The wrapper itself takes no taps; its children do.
> Phones only (the 900px+ tier has the sidebar and no tab bar); browser tabs keep the document scroll.

### `.scene-page--add.scene-page--compact`

CSS, line 1036

> ---- Log screen, layout A (3.13.0): controls first, no scroll at 390x844 and 360x780 ----
> scripts/browser-check/log-layout-fits.mjs measures it. The photo shrinks to a band once an exercise is
> chosen; the last session, "עוד סט זהה", the plate visualizer and the steppers come first.

### `.date-chip`

CSS, line 1061

> Q-48: the רישום screen.

### `.date-sheet-body`

CSS, line 1063

> Q-60: the date sheet. Seven one-tap days, then a month grid; tokens only.

### `html.vp-relayout, html.vp-relayout body`

CSS, line 1087

> Q-69: one forced relayout when the installed app's viewport stays short (app.js checkViewport).

### `.list-row`

CSS, line 1089

> Q-62: the one list row (app.js listRowHtml), on the .exercise-row surface: name + second line at the start,
> best result + chevron at the end. A benchmark looks the same in התקדמות and in the catalog.

### `.scene-page--add .steppers.steppers--row`

CSS, line 1101

> Q-63 P0: 80px, not 96px: on a 320px phone three columns fit (3x96 did not), so the weight stepper is not on a
> second row that starts under the save bar.

### `.more-menu`

CSS, line 1122

> Q-63: the "⋯" menu that holds a club delete.

### `.club-line-form`

CSS, line 1130

> Q-68: the line sheet.

### `.bottom-bar`

CSS, line 1154

> Q-63 P0: the bar is opaque. Its top 30% used to be see-through, so a stepper showed under it and a tap aimed at
> the stepper landed on the save button or the share box. The fade now sits ABOVE the bar and takes no taps.

### `#appToastDock`

CSS, line 1158

> ---- The toast dock (#appToastDock) ----
> UX review, finding 1 - THE SAVE CONFIRMATION SAT ON THE SAVE BUTTON.
> renderToastBar() (app.js) used to emit its own
> `position:fixed; bottom:calc(env(safe-area-inset-bottom,0px) + 84px)`
> element. Measured at 390x844: the toast occupied y=704-760 while
> #bottomBarBtn - the save button that had just been tapped - sits at
> y=716-768, so document.elementFromPoint() at that button's own centre
> returned the toast's card, not the button, for the whole five-second
> window. Every ordinary save covered its own control and ate the next
> tap aimed at it.
>
> Same defect and the same structural fix as the install dock below: the
> toast is a child of #bottomNavWrap now, so "above the bottom bar" is
> the wrapper's own geometry instead of a hand-tuned 84px offset that
> has to be re-tuned whenever the save bar's height, the tab bar's
> height or the safe-area inset changes - the three things that produced
> the 84px in the first place and the reason it was 12px short.
>
> position:absolute, NOT an in-flow sibling the way the install dock is.
> The dock is a one-off banner, so growing the nav by its height is
> fine; a save toast fires on every single save, and in flow it would
> shove the save button 56px up the screen and back down again five
> seconds later, mid-session. bottom:100% puts the dock's bottom edge
> exactly on the wrapper's top edge, so the clearance is exact with the
> save bar showing, with it hidden (display:none on every tab but Add
> and WOD), and with an install dock stacked in between.
>
> pointer-events:none here as well as on the rail inside it: the dock's
> box spans the full width while the card inside is centred and capped
> at 420px, so without it the empty gutters either side of the card
> would swallow taps aimed at the content scrolling underneath. The card
> itself turns them back on - see renderToastBar().

### `.install-dock`

CSS, line 1191

> ---- The install dock (#installBanner / #iosInstallBanner) ----
> UX AUDIT, DEFECT 1 - THE LAUNCH BLOCKER. Both banners used to be their
> own `position:fixed; bottom:0; z-index:59` elements, 163px tall on an
> 844px viewport (y=681->844). .tabbar sits at y=778 and declares no
> z-index at all, and #bottomBarBtn (the primary "רישום סט" save CTA) at
> y=701-761 - so on a fresh install the banner covered BOTH. Measured
> document.elementFromPoint() at each control's own centre returned the
> banner's install button for #tabAddBtn/#tabHistoryBtn/#tabCalendarBtn/
> #tabWodBtn, the banner's close icon for #tabCommunityBtn, and the
> banner's body copy for #bottomBarBtn: someone who had just been offered
> the install prompt could not navigate and could not save their first
> set, because every tap aimed at the nav opened an install prompt.
>
> Raising .tabbar's z-index would have been the wrong fix - it only swaps
> which of two overlapping things wins, leaving the banner drawn under
> the nav and the CTA still unusable wherever they overlap. Instead these
> are now ordinary in-flow children of #bottomNavWrap, stacked ABOVE
> .bottom-bar and .tabbar inside the one fixed element. Consequences,
> all of them the point rather than side effects:
> * Zero overlap is structural, not a z-index race: block layout
>  cannot put two in-flow siblings on top of each other, so this
>  cannot regress by someone adding a z-index elsewhere.
> * Dismissal needs no cleanup. app.js still only writes
>  style.display, and display:none takes the element out of flow
>  entirely - the stack collapses straight back to save button + tab
>  bar with no dead gap left behind.
> * The safe-area inset is still applied EXACTLY ONCE, by .tabbar's
>  own bottom padding (see the comment above). The dock's card
>  deliberately does NOT re-add env(safe-area-inset-bottom) the way
>  it did while it was itself the bottom-most element on screen -
>  doing that now would double-count the inset.
> * z-index 59 goes away with the fixed positioning: the dock inherits
>  the wrapper's 30, so a .modal-overlay (50) now covers it instead
>  of an install prompt floating over an open dialog.
> The band is opaque --bg so content scrolling underneath cannot show
> through the gutter around the card.

### `.install-dock-card`

CSS, line 1229

> Q-63 P0: the full dock was taller than the screen (688px at 375x667, worse at large text), its top - with the
> backup step - out of reach. It is capped below the header and scrolls inside; הבנתי stays pinned at its foot.
> The backup buttons wrap instead of running past the card.

### `body:has(#bottomNavWrap .install-dock[style*="block"]) #app`

CSS, line 1236

> ...and the page's own content gets that much more bottom room while a
> dock is up, so the last card of a log/feed can still be scrolled into
> view instead of parking permanently behind it. There is no class to
> key off - app.js toggles style.display directly and app.js is not
> editable from this pass - so this reads the inline declaration itself:
> showInstallBanner()/maybeShowIOSInstallBanner() set exactly
> `display: block`, every hide path sets `display: none`, and the markup
> ships hidden. A browser without :has() simply drops this rule and
> keeps the plain --bottom-nav-reserve, which costs some scroll room at
> the very bottom and nothing else - the blocker itself is fixed
> structurally above and does not depend on this rule at all.

### `.install-dock-line`

CSS, line 1250

> F-024 (3.17.1): the one-line form of the iOS dock on the log screen (tucked away once an exercise is picked).
> On an iPhone 13 Safari tab (390x664) the full two-step card covered the steppers and the plate picture.

### `.icon-btn`

CSS, line 1261

> Icon-only buttons (a dialog's close x, the dock's dismiss) carry no
> text to give them a hit area, and were rendering 28x31 / 38x41 CSS px.
> WCAG 2.2 AA 2.5.8 asks 24x24; this app's own tap-target floor is 44x44
> (.tabbtn, .stepper-btn and .cal-nav-btn all already declare it), so
> these match the app rather than the legal minimum. The glyph inside is
> untouched - this only grows the transparent area around it, so nothing
> moves visually.

### `.icon-chip`

CSS, line 1271

> Shared tinted icon chip, reused by the Phase 2 nav menu and anywhere a
> generic gray icon badge would otherwise be re-derived inline per call
> site. color-mix() keeps every tint theme-correct automatically — it
> always mixes against the live value of the base color custom property,
> so it never needs separate light/dark literals the way a baked rgba()
> copied from a single-theme mockup would.

### `#navMenuBtn, #notificationsBellBtn`

CSS, line 1285

> UX audit, defect 3: the header's hamburger and notification bell are
> .icon-chip instances, so they rendered exactly 30x30 - the two most
> reachable global controls in the app, both under the 44px floor.
> .icon-chip is shared with the nav menu's list rows, so growing the chip
> itself would resize every row that uses it. These two take the hit area from a transparent ::after
> instead: the 30px chip still LOOKS like every other chip, while a tap
> anywhere in the 44x44 box around it resolves to the button (a
> pseudo-element hit-tests as part of the element that generated it).
> Safe here specifically because these two sit at opposite ends of the
> header row with the logo between them - the expanded boxes cannot
> overlap each other, or any other target, the way they would inside a
> dense icon cluster.

### `.icon-btn-sm`

CSS, line 1299

> Button/interaction consistency pass: the edit/delete icon pairs on a
> log entry (app.js) rendered ~23px tap targets - a raw inline
> `padding:4px` around a 15px SVG, never given the 44px floor the rest
> of the app converged on. The ::after hit-area trick just above this
> rule is deliberately NOT reused here: that trick only works because
> the header's two targets sit at opposite ends of the row with nothing
> between them. Edit and delete sit side by side with a 6-10px gap -
> two invisible 44px boxes centered on them would overlap, which for an
> edit/delete PAIR is the one failure mode actually worth avoiding (a
> tap meant for "edit" resolving to "delete" instead). Growing the real
> box, so the two stay visually and functionally distinct, costs a
> slightly taller row; that is the correct trade for a destructive
> action sitting this close to a non-destructive one.

### `.footer-note`

CSS, line 1313

> Button/interaction consistency pass: the "reset to today" date button
> was one full inline style, byte-identical, copy-pasted between the Add
> and WOD tabs (app.js) - not yet diverged, but the one place two
> buttons duplicated a whole ad-hoc style instead of sharing a class.

### `.link-btn`

CSS, line 1319

> Launch-readiness audit, A5 (axe, WCAG 2.2 AA 2.5.8 target-size).
> These rendered 42x13 and 92x13 CSS px - well under the 24x24
> minimum - so sign-out and delete-account were genuinely hard to
> hit on a phone. inline-flex + min-height gives a real hit area
> without changing where the text sits.
> UX audit, defect 3: 11px/24px was still the floor for about a dozen
> real actions (export/import backup, privacy/terms, skip, share a
> medal, save a session note), so it is raised to 13px/36px. NOT to
> 14px/44px: .link-btn is deliberately this app's de-emphasised INLINE
> link idiom - several call sites render two or three of them on one
> line separated by a `.`, and one sits inside a .header cell beside the
> greeting, so at 44px those rows become a wall of buttons and the
> header reflows. Anything that is a real primary action already uses
> .chip-btn or .save-btn instead; the two places where a .link-btn was
> genuinely standing in for a CONTROL (appearance, text size) get the
> segmented treatment just below.

### `.link-btn--tap`

CSS, line 1337

> UX review, finding 4. The 36px floor above is right for the INLINE
> idiom it was written for - two or three links on one line, one of them
> inside a .header cell - and wrong for a .link-btn that is alone on its
> own line and is the only way to perform its action. Four of those in
> the training log measured 36px tall: the day-summary row and the
> ladder/superset entry point on Add, the superset partner picker inside
> the ladder panel, and "שמירת הערה", which is a SAVE.
>
> 44px is this app's own tap-target floor (.tabbtn, .stepper-btn,
> .cal-nav-btn, .icon-btn all declare it) and four other .link-btn call
> sites already carry `style="min-height:44px"` inline to reach it. This
> is that same value with one definition instead of a fifth copy, and it
> is opt-in per call site precisely so it does not reach the inline rows
> the comment above is protecting. Only min-height - font-size, the
> underline and the padding are untouched, so the link looks exactly as
> it did and only its transparent hit area grows.

### `.link-btn--tap`

CSS, line 1353

> Q-74: 44 px each way (a short word like "חזרה" or "אין לי" was 39-42 px wide).

### `.segmented, #themeRow, #textScaleRow`

CSS, line 1355

> UX audit, defect 3 - THE SETTINGS ROWS ARE CONTROLS, NOT LINKS.
> app.js's renderThemeRow()/renderTextScaleRow() emit each option as an
> 11px underlined .link-btn and mark only the SELECTED one with an
> inline `text-decoration:none`, which left the underline - the one
> thing on the row that reads as "special" - sitting on the option that
> is NOT active. Read literally, both rows advertised the wrong answer.
> app.js is out of scope for this pass, so this restyles the two rows it
> already hands us (#themeRow / #textScaleRow, both role="radiogroup")
> into this app's own segmented-control idiom - the same recessed track
> and raised active pill .subtabbar/.subtabbtn uses for WOD Rx/Scaled -
> rather than inventing a third convention. The inline color/font-weight/
> text-decoration app.js writes on the selected option still win the
> cascade for those three properties, and now reinforce the pill instead
> of being the only signal there is. The `.` separators are meaningless
> inside a segmented track and are already aria-hidden, so they are
> hidden here too.
>
> Design spec section 4.1 names this component .segmented/.segmented-opt
> and says explicitly that it must NOT inherit .link-btn (that class's
> underline is the whole cause of the inverted state). Both selectors are
> shipped here on one grouped rule: .segmented-opt is what app.js should
> emit once it can be edited, and the #themeRow/#textScaleRow selectors
> make today's .link-btn markup render identically in the meantime, so
> the migration is a class swap with no visual change and no second copy
> of these values to keep in sync. .segmented-opt is declared AFTER
> .link-btn on purpose: equal specificity, later wins, so an element
> carrying both classes gets the control treatment - no !important.
> The selected state carries three redundant signals (filled surface,
> brass rim, heavier weight) so it survives greyscale, colour-blindness
> and the light theme, per the spec.

### `.segmented, #themeRow, #textScaleRow`

CSS, line 1385

> Q-61: a wrapping row, not fixed columns: at large text an option moves to the next line instead of
> breaking inside the word ("כה / ה").

### `#textScaleRow`

CSS, line 1389

> Partial mitigation for spec 4.2, which this file cannot finish: the two
> tracks sit inside one "מראה" card with no visible label of their own
> (their only labels are aria-label, invisible to a sighted member), so
> as identical-looking tracks 8px apart they read as one four-option
> control. The real fix is the visible `ערכת צבעים` / `גודל טקסט`
> labels + aria-labelledby, which live in app.js's renderThemeRow()/
> renderTextScaleRow(). Until then, separate them enough to read as two.

### `.segmented-opt[aria-checked="true"], #themeRow [role="radio"][aria-checked="true"], #textScaleRow [role="radio"][aria-checked="true"]`

CSS, line 1398

> Q-61 (owner 2026-11-19): ONE selected state for every segmented control - filled accent, white text, no
> gold outline (rejected on the הרמה/WOD toggle). --seg-selected-* in the token block; 4.5:1 is tested.

### `.settings-pane`

CSS, line 1401

> COMM-323: card-based Settings redesign. Noam's own .settings-* CSS
> wasn't something this workspace could copy verbatim (crossfit-pwa-Noam
> isn't checked out here) - this reuses already-established components
> instead of guessing at Noam's exact values: .card's elevation for each
> section, .who for the profile card (unchanged - it's already exactly
> this "avatar + name" component, just reused instead of duplicated),
> .icon-chip for the edit action, .chip-btn.danger for the destructive
> zone. Replaces the old flat .divider-label + bare .card list.

### `.settings-warn`

CSS, line 1412

> COMM-355: same cloud-aware 5/30-day staleness signal as before, now
> with the icon+box treatment a plain colored line lost somewhere along
> the way, instead of reverting to a flat rule with no cloud-awareness.

### `#appConfirmOverlay`

CSS, line 1417

> THE CONFIRM SHEET MUST WIN EVERY TIE. Live bug hunt, fresh round 5
> (2026-09-15) - HIGH, reproduced live.
>
> appConfirmOverlay is not a permanent top-level overlay like the others.
> renderAppConfirmSheet() injects it INSIDE #content, which is inside #app
> (this file, line ~2287) - while settingsOverlay, wodPickerOverlay,
> feedbackOverlay and the rest are declared AFTER #app closes. With every
> one of them at the same z-index:50, DOM order decides paint order, and
> the nested one loses that tie to every later sibling.
>
> So a confirm raised from inside another dialog - the delete-custom-WOD
> confirm opened from the WOD picker - was VISIBLE but not clickable:
> elementFromPoint at the "מחיקה" button resolved to a WOD row behind it,
> and a real tap either did nothing or fired pick-wod on whatever row sat
> at that pixel, while the sheet stayed open and dead. Only Escape, the
> backdrop and the back button still worked.
>
> 55, not 60: above every .modal-overlay, still below the update banner
> (z-index:60) and the install dock (59), which are page-level chrome
> rather than dialogs and should not be buried by a confirm.

### `.modal-overlay.open`

CSS, line 1439

> Q-62: sheets arrive, they do not pop: the backdrop fades in and the sheet slides up, briefly. The global
> prefers-reduced-motion rule switches both off.

### `#celebrationOverlay.arrival-card`

CSS, line 1445

> Fresh-eyes audit, trainee persona: the first-log arrival card (app.js's
> showCelebration({arrival:true}), fires exactly once per member) used
> to sit on the same 60%-opacity scrim as every routine celebration, so
> the still-interactive log form behind it (weight slider, %-of-1RM
> chips) visibly competed with the one message this app most wants to
> land cleanly. Scoped to this one card via a class, not a change to
> .modal-overlay itself, which every other dialog in the app still uses
> unchanged.

### `.modal-sheet`

CSS, line 1454

> Live bug hunt round 5 (2026-09-11): width:100% here was uncapped for
> every width below the ≥900px block's own 592px fix further down - #app
> itself stays locked to its mobile max-width:480px across the ENTIRE
> 480-899px tablet gap (nothing widens it before 900px), but this rule
> had nothing keeping the sheet in step, so it stretched to the full
> viewport instead - measured live at 700px wide on a 700px-wide phone-
> in-a-tablet's-clothing viewport, sitting on top of a page still
> visually a narrow 480px mobile card. Every dialog in the app shares
> this one rule (confirm sheets, pickers, WOD builder, achievements,
> notifications, invite forms...), so this single line was the fix for
> all of them at once. 512px = #app's own 480px content measure + its
> 16px padding on each side (line ~375) - same formula the ≥900px
> block's own 592px already documents, just for the measure that
> applies below that breakpoint instead of above it.

### `#navMenuSheet > .modal-head, #settingsSheet > .modal-head, #achievementsOverlay .modal-head`

CSS, line 1470

> #navMenuSheet, #settingsSheet and #achievementsOverlay's sheet are the
> .modal-sheet instances that go full-height (align-items:stretch on
> their overlay, height:100%/100svh on the sheet) - every other
> modal-sheet anchors to the bottom (align-items:flex-end, the
> .modal-overlay default) and never reaches the top of the screen, so
> this only needs to target these three. Without it, their close button
> and title render flush against the very top edge - the same status-bar
> collision #app's own padding and the body::before scrim (above) exist
> to prevent, but neither helps a position:fixed overlay with its own
> z-index:50, higher than the scrim's 40.
> #achievementsOverlay was missing from this list until a live report
> ("this button can't be reached") - its modal-head is additionally
> position:absolute (line ~1907, for the scrolling-under-content look),
> which does not opt out of this padding: an absolutely positioned box
> still has its own top-edge collision with the status bar to solve.

### `.search-box:focus-within`

CSS, line 1491

> The input itself is intentionally borderless/transparent (it sits
> inside .search-box's own decorated pill), but that meant outline:none
> on the input left a keyboard user with no visible focus state at all -
> the one gap in this app's otherwise-universal :focus-visible coverage.
> :focus-within on the container is the right place for it: highlights
> the whole pill, not just the invisible input inside it.

### `.search-box`

CSS, line 1498

> Q-63: min-width:0 - an input's intrinsic width (about 20 characters) pushed the box past the sheet at large
> text, and the sheet scrolled sideways to show it (exercise and WOD pickers, 360px at 200%).

### `.search-box input`

CSS, line 1501

> Q-74: the field itself is the 44 px target (it was 21 px inside an 8 px-padded box).

### `#iosInstallHow .join-step, .install-card .join-step`

CSS, line 1503

> Q-52: the shared install steps inside the iOS banner wrap at large text instead of running out.

### `#navMenuList`

CSS, line 1507

> Fresh-eyes audit: a regular member's nav menu is profile row + one
> settings link, since every main destination already lives in the
> bottom tab bar - renderNavMenuList()'s own version-footer line reads
> as an afterthought stuck right under "הגדרות" without this, instead of
> the deliberate close to the sheet it's meant to be. Scoped to this one
> id, not the shared .modal-list class every other overlay also uses.

### `.who`

CSS, line 1514

> Nav menu (replaces the old top tabbar) and its user-info card.

### `.who-name`

CSS, line 1517

> Live bug hunt (2026-09-11): an 80-char unbreakable name (cleanStr's own
> cap, e.g. one long repeated character with no spaces) overflowed this
> flex item's edge and bled under the settings edit-icon button and card
> border - the wrapping div already carries flex:1;min-width:0 so the
> item CAN shrink, but nothing here told a long word it was allowed to
> break instead of overflowing. Community's post-body composer already
> wraps the same kind of extreme input correctly; this brings .who-name
> in line with it.

### `.who-sub`

CSS, line 1526

> The same break rule .who-name carries, for the member rows that render a
> name from the server. Live bug hunt, fresh round 7 (2026-09-15): the
> overflow-wrap fix was added for one screen and scoped to that one
> selector, so an 80-character unbroken Hebrew name in a SEARCH result or
> the members directory still rendered as one 800px line inside a 354px
> row - measured bleeding to -440px, off the edge of the viewport and
> under the row's own buttons. A long single-token name is not exotic in
> Hebrew, and these rows take their text from whatever a member typed.

### `.navrow.tabbtn`

CSS, line 1539

> Nav rows also carry .tabbtn (see renderNavRows() in app.js). A bare .tabbtn
> rule still exists above for the old tabbar's own accessibility-floor
> test, so cancel its tabbar-specific look here with a same-source,
> higher-specificity compound selector rather than editing that rule.

### `.navrow.tabbtn`

CSS, line 1543

> flex-direction/justify-content ADDED (real-phone report: "the main menu
> mixes two styles - centered large icons for the two management items and
> chevron rows for the rest"). .tabbtn above declares
> `flex-direction:column; justify-content:center` and .navrow declares
> neither, so the cancel list here - written to undo .tabbtn's "tabbar
> look" - silently left both standing: the hamburger's own rows
> (ניהול מערכת / ניהול המועדון, the only non-main destinations on a phone)
> rendered as centred icon-over-label cards while every row around them,
> which does NOT carry .tabbtn, rendered as an icon-label-chevron row.
> Same specificity as .tabbtn (0,1,0 each) and .navrow comes later in this
> file, which is why every OTHER property in that rule did get cancelled
> and these two were the exact pair left over.

### `.navrow.tabbtn.active`

CSS, line 1556

> COMM-350: same tint percentage and shadow as .tabbtn.active (bottom tab
> bar) now that COMM-327 settled the nav IA - both are the same "which
> section am I in" idiom, just rendered as a row instead of a bar
> segment. No cap accent here (::before on .tabbtn.active) since that's
> tied to the physical, always-visible tab-bar layout the comment on
> that rule describes; a menu row read top-to-bottom doesn't need it.
> .subtabbtn (WOD Rx/Scaled) stays its own solid-pill segmented-control
> treatment on purpose - a different widget convention, not a nav tab.

### `.desktop-sidebar`

CSS, line 1568

> Desktop / wide-viewport layout. Everything here lives inside the media
> query on purpose - below 900px .app-shell/.desktop-sidebar have no
> rules at all, so the mobile layout (#app centered, max-width:480px,
> unchanged from before this phase) is completely untouched.

### `@media (min-width: 900px)`

CSS, line 1573

> Same "no rules at all below the breakpoint" treatment as
> .desktop-sidebar directly above - #contextCol is in the markup at every
> width but is display:none by default, so the phone layout cannot see
> it. See the ≥1200px block further down for what it becomes.

### `#navMenuBtn`

CSS, line 1583

> The mobile nav menu (hamburger + full-page overlay) is replaced by
> this persistent sidebar at this width - hide the trigger and, for
> belt-and-suspenders, the overlay itself (it can only ever be open
> here if someone resizes down mid-session and back up; .open still
> wins if that happens, this only affects the closed default).

### `#bottomNavWrap .tabbar`

CSS, line 1590

> Same reasoning as #navMenuBtn just above: the sidebar already covers
> every destination (including Community), so the fixed mobile bottom
> nav is redundant clutter at this width, not a second way in.

### `.modal-sheet`

CSS, line 1596

> .modal-sheet is width:100% - correct on a phone, where 100% IS the
> content measure, and wrong at every width above this breakpoint,
> where nothing caps it. Measured at 1440x900 before this rule:
> #settingsSheet 1440px wide, so #themeRow ran to 1374px and each of
> its three options to 452x44 - a 10:1 segmented button, on the
> screen whose whole point (spec §4.1) is that a control should look
> like a control. The exercise picker was the same shape: 1400px-wide
> rows carrying one word each, pinned to the far right.
>
> 592px = #app's own 560px content measure + the sheet's 16px inner
> padding on each side, so a sheet holds the same line length as the
> column it covers instead of inventing a second, much wider one.
> Centred with a logical auto margin rather than justify-content for
> the reason spelled out on .install-dock below.
>
> This is NOT the same thing as spec §6.2's "at ≥1200px the pickers
> render in the context column instead of over the page" - that is a
> re-mount and needs the JS this file does not own. The two do not
> collide: a picker mounted into #contextCol is not a .modal-sheet
> and never matches this rule. Until then, a capped centred sheet is
> strictly better than a 1440px band.

### `.install-dock`

CSS, line 1618

> The install dock is a mobile bottom SHEET - full-bleed, flat to the
> screen edge, top corners rounded into the tab bar underneath it. None
> of that is true here: there is no tab bar at this width (hidden just
> above), and a 448px sheet centred in a 1440px viewport lands at
> x=496-944 while the content column it belongs to sits at x=300-860,
> so it reads as an orphaned mobile artefact rather than part of the
> page (measured at 1440x900). At this width it becomes what it
> actually is on a desktop - a corner toast: no full-width band, real
> margins off the viewport edge so its shadow is not clipped, and
> pushed to the far side from .desktop-sidebar (which is a sticky card
> at the top of the inline-start side).
> The card's own `margin:0 auto` is what centres it on phones, so the
> desktop placement is expressed as auto on ONE side only - a logical
> margin rather than a flex justify-content, because in an RTL flex row
> flex-start/flex-end read backwards to most people and this is exactly
> the kind of rule that gets "fixed" the wrong way later.

### `.movement-btn`

CSS, line 1641

> Security hunt round 8: the delete-custom-wod X had zero gap to the
> pick-wod button beside it - pick-wod is flex:1 and fills all remaining
> row width, so space-between alone left nothing between them. gap is
> subtracted from that available space before the flex:1 child grows
> into it, so this creates real separation without touching either
> button's own layout.

### `.cal-panel`

CSS, line 1651

> COMM-341: the month grid used to float directly on the page background
> with no summary at all - a real feature loss (training-days/sets/PR
> count), not just a styling gap. .cal-panel wraps header+grid+legend+
> stats in one bordered/shadowed card, matching every other data
> surface (.card/.chart-card) in this app.

### `.cal-cell`

CSS, line 1669

> UX audit, defect 3: seven cells share a ~326px row inside
> .cal-panel, which fixes their WIDTH at about 43px - there is no width
> left to give without overflowing the panel horizontally. min-height
> takes the one axis that is free up to the 44px floor (aspect-ratio
> still sets the width; min-height wins over it for the height).

### `.cal-cell`

CSS, line 1674

> A GRID, NOT A CENTRED COLUMN, and that is the whole of the "days with a
> dot shift up" report. As a flex column with justify-content:center, a
> cell containing [number] centres one box and a cell containing
> [number][dot] centres two - so every day with training sat
> (dot + gap)/2 = 3.5px higher than every day without, and a calendar
> month read as two interleaved rows of numbers. Measured in Chromium at
> 390x844 before and after.
> Two explicit rows fix it by construction rather than by tuning: row 1
> holds the number and is the same height in every cell in the grid, row 2
> is the dot lane and is reserved whether or not a dot is placed in it.
> Auto-placement puts the number in row 1 and the dot in row 2 with no
> markup change (renderCalendarGrid emits exactly those two children, in
> that order). The number therefore cannot move, which is what was asked
> for; the dot moves down into space that was always there.

### `body[data-scene] .cal-cell`

CSS, line 1695

> Scene-scoped calendar redesign (2026-09-08 redline): every cell had
> its own bordered/filled square, which read as a grid of buttons
> rather than a calendar - "using large boxes around every date" is
> called out explicitly as a rejection condition. Scoped to
> body[data-scene] rather than replacing .cal-cell/.cal-daynum
> globally, since the underlying elements/classes are unchanged (same
> markup, same data-action, same today/selected/hasData booleans) - only
> the immersive History screen gets the circle treatment; nothing else
> in the app that might reuse these classes is touched.

### `body[data-scene] .cal-cell`

CSS, line 1704

> The same two-row grid as the base cell above, for the same reported
> defect - this is the rule the Calendar screen actually hits, and the
> base one is its twin. The circle drops 38px -> 34px because row 1 is now
> the cell height minus the 7px dot lane (44 - 7 = 37px at this screen's
> own `height:44px`), and a 38px circle in a 37px row is an overflow, not
> a layout. 34px keeps the 44px cell itself as the tap target, which is
> what the accessibility floor measures.

### `body[data-scene] .cal-cell.today .cal-daynum`

CSS, line 1713

> Today: a subtle ring, not a filled shape - distinguishable from
> "selected" without relying on color alone (SCREEN_ACCEPTANCE.md:
> "selected date, workout date and today remain distinguishable without
> color alone").

### `body[data-scene] .cal-cell.selected .cal-daynum`

CSS, line 1718

> color:var(--avatar-ink), not #fff - see the twin of this rule further
> down the file (the one that used to hard-code #d92f2b) for the measured
> contrast numbers. Both are corrected, not just the one that wins.

### `.chart-compact`

CSS, line 1723

> The compact stand-in for a chart with too few points to be a trend
> (renderCompactChart, app.js). Built from tokens only - --surface2,
> --border, --chalk, --brass, --steel - so it themes itself and needs no
> duplicate in either dark block, which is also why it has no colour of
> its own to get wrong. One row per point, the value in the same mono/brass
> treatment the plot's own PR dots and the card's headline use.

### `.rx-toggle`

CSS, line 1739

> Design spec section 3.6 — RX IS THE DEFAULT AND THAT IS A DATA-INTEGRITY
> BUG, NOT A COPY BUG.
>
> `Rx` means "as prescribed, full weights". A beginner is almost always
> Scaled. app.js opens the log form with `let wodRx = true` (app.js:371),
> so unless she finds and understands two undefined English words, her
> session is silently recorded as HARDER than it was — in a history she
> can never audit, because neither word is defined anywhere in the app.
> That is a wrong number in the database, not a wording problem.
>
> THE MARKUP IS app.js's (app.js:4481-4483) AND IS NOT CHANGED HERE. What
> this file can ship ahead of it is the styling that change needs, written
> so it is inert until app.js emits the new labels and harmless — in fact
> an improvement — in the meantime:
>
> * min-height:44px. Today's .rx-btn is a ~40px target for the single
>  most consequential binary choice on the screen. This is a straight
>  accessibility fix that stands on its own whatever app.js does.
> * A column layout and .term-sub support, so each chip can carry the
>  Hebrew-first label with its one-line gloss underneath
>  (`מותאם (Scaled)` / `במשקלים שמתאימים לי`) — the same tier-1 pattern
>  the WOD-builder format chips already use.
> * .rx-toggle.unset, the "neither chip is selected yet" state. Dashed
>  rather than coloured, because an unmade choice must not look like a
>  made one — which is exactly how today's pre-selected Rx reads.
>
> WHAT app.js STILL HAS TO DO is listed in the handover notes: drop the
> `= true` default, disable the save CTA until a choice exists, emit the
> Hebrew-first labels and remember the member's last choice as their
> personal default. CSS cannot fix a wrong default.

### `.rx-toggle`

CSS, line 1769

> flex-wrap plus the flex-basis/min-width on .rx-btn below, added with the
> Rx+ option (2026-09-19): the toggle now holds THREE chips, and three at a
> bare flex:1 on a 360px phone leave ~110px each, which "מותאם (Scaled)"
> does not fit at 15px. Wrapping lets a chip drop to the next row on the
> narrowest screens rather than squeezing all three. min-width is on
> .rx-btn itself rather than in a `.rx-toggle .rx-btn` rule of its own,
> because the 3.6 guard in test/community-term-disclosure.test.mjs reads
> the FIRST rule whose selector ends in that class name and checks it for
> min-height:44px - so a second, more specific selector ending in the same
> class would shadow the real declaration block from it. (For the same
> reason, do not write that pattern out in prose here either: the guard's
> regex does not know a comment from a rule.) No colour in any of it, so
> there is nothing to mirror into the two dark blocks.

### `.rx-btn.active-rx`

CSS, line 1785

> Q-53: the selected chips name their state in --chalk (AA on the tinted fill); green, yellow and blue stay in the
> border and the fill.

### `.rx-btn.active-plus`

CSS, line 1789

> Rx+ — "heavier than prescribed". Built from color-mix over var(--blue)
> rather than a literal rgba, which is the fix the .active-type comment
> just below spells out: a hard-coded tint cannot follow a token across
> themes, and --blue is a different colour in light and dark. Because
> every part of this rule is a token, it themes itself and needs no copy
> in either dark block.

### `.rx-btn.active-type`

CSS, line 1796

> Direction 06 token fix: this literal (201,75,41) was the PRE-redesign
> light --energy's rgb, so once light --energy moved to match dark's
> coral, this tint silently stopped matching its own border-color/color
> (both var(--energy)) in light theme. color-mix derives it from the
> live token instead, the same way .icon-chip-energy already does, so it
> can never drift from --energy again regardless of theme.

### `.rx-btn.active-type`

CSS, line 1802

> color:var(--energy-text), not --energy - same fix, same reason, as
> .format-chip.active above (found in the same light-theme axe pass).

### `.rx-btn .term-sub`

CSS, line 1805

> The gloss inherits the chip's own colour once that chip is selected, the
> same way .format-chip.active .format-chip-sub does — a steel-grey
> subtitle on a green chip reads as disabled text rather than part of the
> selected option. Slightly dimmed so it stays subordinate to the label.

### `::placeholder`

CSS, line 1812

> Q-53: field borders at 3:1 against their surface (WCAG 1.4.11), placeholders at 4.5:1.

### `[data-invite-management-section]`

CSS, line 1815

> Live bug hunt (2026-09-11): the ≥1200px staff-tier rule widens #app to
> ~940px for genuinely tabular admin work (roster, moderation queue,
> analytics) - see that rule's own comment further down. The person-
> invite and shared-code creation forms render in that same widened
> container but are single-field forms, not tables: .text-input's own
> width:100% stretched them to the full measure regardless - measured
> live at 1440px, an 89px submit button next to an 874px number input.
> No media query needed: this only ever binds once the container is
> wider than the cap, which never happens at mobile widths, so it is a
> no-op there rather than a second breakpoint to keep in sync. 448px
> matches .save-btn's own established narrow-single-column cap
> elsewhere, rather than inventing a new number.

### `input[type="date"], input[type="datetime-local"], input[type="time"]`

CSS, line 1828

> SIBLING DRIFT, fixed: every rule in this block used to name
> input[type="date"] alone, so the four <input type="datetime-local">
> controls in the community layer (the announcement expiry and the event
> form's start/end/registration-deadline) got neither the color-scheme
> token nor the dark-theme indicator invert their date-only siblings have
> had all along. The selector list is the fix; nothing about the date
> behaviour changes.

### `input[type="date"], input[type="datetime-local"], input[type="time"]`

CSS, line 1836

> THE WIDTH BOUND, which is what stops the expiry field escaping its card.
> A native date/time control sizes to its own segment text, and WebKit
> (every iPhone in the club) treats that as an intrinsic MINIMUM it will
> not shrink past - so `.text-input{width:100%}` is simply ignored once
> the rendered format is wider than the card, and in an RTL column the
> overflow lands past the card's left edge. Chromium honours the 100%
> already, so this is a no-op there rather than a second layout to keep in
> sync. appearance:none is what drops the intrinsic sizing; .text-input
> already supplies the background, border, padding and colour underneath
> it, so the control keeps looking like every other field on the card
> instead of like a native widget that wandered in. min-width:0 answers
> the flex-child case (the event form's two-up rows), max-width:100% the
> block case (the announcement expiry).

### `.format-chip.active`

CSS, line 1858

> color:var(--energy-text), not --energy: found by a light-theme axe
> pass this session - --energy (#E85D3D since it was unified across
> themes earlier today) is a FILL/border tone, 3.46:1 against white,
> under the 4.5:1 small-text floor. --energy-text exists for exactly
> this (see its own :root comment) and every other active-chip-style
> control in this file already goes through it; this one and
> .rx-btn.active-type below did not.

### `.format-chip-sub, .term-sub`

CSS, line 1866

> COMM-324: a one-line description under each format's name (e.g. "זמן" /
> "כמה מהר סיימתם") - lost somewhere along the way even though the chip
> already had room for it.
> Design spec section 3 (jargon), TIER 1 - PERMANENT INLINE GLOSS. COMM-324
> shipped the right copy and then buried it: 9.5px made the explanation of
> the hardest words in the app (AMRAP, EMOM) the SMALLEST type in the app,
> which is the one thing a gloss must never be. Raised to the spec's 13px.
> .term-sub is the spec's own name for this component so that the other
> glosses it lists (Rx/Scaled, the score-type row) can reuse one rule
> instead of re-deriving it; .format-chip-sub is kept as the selector the
> existing markup already uses, sharing the identical declaration rather
> than being a second, drifting copy of it.

### `#wodBuilderFormats`

CSS, line 1880

> ...and the format row becomes 2x2 rather than 4-across. At 390px, four
> flex:1 chips are ~85px wide, where a 13px gloss like "כמה סיבובים
> הספקתם" wraps to four ragged lines - the spec's rule is "shorten the
> gloss, don't shrink the type", and the copy is explicitly to be kept
> verbatim, so the row is what gives. Two columns put each gloss on one
> or two lines at the same 13px. Keyed on the id because the markup's
> .flex class is shared app-wide; the row is a role="radiogroup" whose
> options carry no meaningful DOM order beyond reading order, so a grid
> changes nothing for assistive tech.

### `.wodbuild-card-details, .wodbuild-card-moves`

CSS, line 1890

> COMM-324: WOD Builder's two-card layout (details, then optional
> movements) with the create button pinned to a footer instead of sitting
> mid-form - Noam's own code comment says it fixed this exact placement
> problem, which Community had regressed back into. .wodbuild-foot is a
> sibling of .modal-list (not inside it), so .modal-sheet's flex column
> keeps it visible under the scrollable content regardless of scroll
> position, the same structural trick #bottomNavWrap already uses.

### `.movecheck-box`

CSS, line 1901

> .movecheck-box carries no box styling of its own any more: it is drawn
> by the one checkbox rule further down (search "ONE CHECKBOX"), which
> this selector is listed in, so the WOD builder's movement rows and every
> real <input type="checkbox"> in the app are the same 18px brass box.

### `:root`

CSS, line 1907

> ---- Achievements / medals ----
> Tier metal tones are deliberately the same in both themes — gold is
> gold regardless of page theme, only the surface around it changes.

### `.medal-face`

CSS, line 1915

> Live bug hunt, round 10 (2026-09-11): every tier/color rule below used
> to be a DESCENDANT selector (".tier-bronze .medal-rim") reaching from
> the outer <svg class="tier-bronze"> down into <path class="medal-rim">
> - but that path lives inside a <symbol>, only present via <use
> href="#medalCircle"/>. Confirmed live (a minimal isolated repro) that
> this Chromium build does not match a descendant combinator across a
> <use> reference, even though the referenced content visually renders -
> so every one of these color/glyph rules silently applied to nothing.
> 40 of the app's 59 achievements (every milestone/Rx/capstone badge -
> everything except the PR/streak tiers, which were already migrated to
> plain PNG plate images and never hit this path) rendered as a flat,
> colorless circle/shield with no glyph, both in the unlock celebration
> and the achievements screen. currentColor and CSS custom properties DO
> reliably inherit across a <use> boundary (this is the standard,
> documented fix for exactly this class of bug) even though descendant
> SELECTORS matching into the referenced content do not - so every rule
> below is now a plain, non-descendant selector on the class itself,
> fed by a custom property inherited from whichever tier/type class is
> on the outer wrapper.

### `.medal-badge.earned .medal-shape-plate .medal-plate`

CSS, line 1955

> Real device feedback: an earned plate medal's glow looked like a square,
> not a circle - on the actual phone this screenshot came from, not in
> this repo's own Chromium checks, which is exactly the signature of a
> known WebKit gap: filter:drop-shadow() on an ANCESTOR div, tracing the
> alpha of a DESCENDANT circle made of border-radius+overflow:hidden (not
> an SVG path), is not reliably clipped to that circle in every engine -
> some fall back to the ancestor's own rectangular layout box. The other
> two medal shapes (shield/circle) are plain SVG with a real vector path,
> which drop-shadow traces correctly everywhere, so they keep using it
> below. A plate's glow moves to box-shadow instead, applied directly to
> .medal-plate (the actual element carrying border-radius:50%) - box-
> shadow's shape is defined by spec to follow its own element's border
> radius, with no filter-compositing ambiguity to fall back from.

### `.medal-rule`

CSS, line 1990

> UX audit, defect 3: 9px was the smallest text in the app after the
> nav labels, and it is real content - the criteria that explain how a
> medal is earned. 11px is as far as it goes here: .ach-grid columns are
> minmax(72px,1fr), so a rule like "רישום ראשון של Filthy Fifty כ-Rx"
> already wraps to three lines at this width. A genuine 14px floor for
> this string needs the badge grid itself to become wider cells or list
> rows - a markup change in app.js, not a font-size here.

### `.medal-rule`

CSS, line 1997

> overflow-wrap:anywhere - real-phone report: "the medal description for
> אתלט שלם is clipped at the screen edge". That medal's caption ends in
> "(סקוואט/דדליפט/לחיצה/אולימפי/משיכה)", which contains no space at all:
> 38 characters the line breaker cannot split, inside an .ach-grid cell
> that is minmax(72px,1fr). Nothing here was wrong about WHERE it broke -
> there was no break available, so the word simply ran past the cell, past
> the sheet and off the viewport. anywhere, not break-word: break-word
> still refuses to break a word when it would fit on a line of its own,
> which is exactly this case at this width. Property only, no colour, so
> it needs no dark-theme twin.

### `.medal-badge.earned .medal-shape:not(.medal-shape-plate)`

CSS, line 2009

> :not(.medal-shape-plate) - a plate's glow is box-shadow on .medal-plate
> now (see that rule above); the shield/circle SVG shapes below keep
> drop-shadow, which correctly traces a real vector path in every engine.

### `.ach-section-title`

CSS, line 2030

> Section headings take the display pairing too, which is most of what
> makes a screen read as designed rather than assembled. WEIGHT 400 IS NOT
> A TYPO: Anton and Secular One each ship a single 400 cut, so asking for
> 800 here would make the browser synthesise a fake bold and smear both
> faces - the same reason .page-title and .celebration-title above are 400.
> Size goes up a little to carry the lighter weight.

### `.chip-btn`

CSS, line 2039

> Community tab: real buttons and admin-only framing, instead of the
> 11px underlined .link-btn (meant for a de-emphasized action like
> "delete account") standing in for every primary action.

### `.chip-btn`

CSS, line 2042

> min-height 44px: the same touch floor .icon-btn, .tabbtn, .stepper-btn and
> the log-row icons already carry, and which this file elsewhere calls "the
> 44px touch target the accessibility-floor test pins". .chip-btn was the
> one interactive class that never got it - measured live at 35px for an
> RSVP chip and 37px for a dialog's close button, and still only ~43px at
> the app's own large text setting. Live bug hunt, fresh round 4
> (2026-09-15). Chips carry real actions in the Community dialogs (RSVP,
> leave a challenge, share, and the X that closes challengeView and
> eventView), so this is a thumb-accuracy floor, not decoration.

### `.chip-btn.primary`

CSS, line 2052

> The primary action carries a tinted shadow so it reads as the one thing
> to press, matching .save-btn's existing treatment rather than inventing a
> second language for the same idea. Tinted with --energy, not black: a
> grey drop under a warm button looks like dirt.

### `.chip-btn.selected`

CSS, line 2057

> .primary was doing double duty as both "primary action" (compose, send,
> save) and "this filter/scope is selected" (feed scope, leaderboard
> scope, mod-queue status) - identical fill, so a selected filter chip
> was visually indistinguishable from a submit button, and a screen with
> both read as a wall of orange. Selected state gets its own, quieter
> treatment; .primary stays reserved for actions.

### `.chip-btn.danger`

CSS, line 2064

> One shared "this is destructive" treatment instead of 3 ad hoc inline
> styles (a bare red border+text on a plain chip, or a full red fill
> duplicated verbatim at two confirm-dialog call sites). Combined with
> .primary for the full-fill confirm/run buttons; alone for a plain chip
> that just needs to read as destructive (remove member, delete draft).

### `button:disabled, input:disabled, textarea:disabled, select:disabled`

CSS, line 2072

> No rule anywhere styled [disabled] - 75+ disabled buttons across the
> app (a busy submit, a parked filter, a checkbox mid-save) rendered
> pixel-identical to an enabled one, cursor:pointer included. One rule,
> every button/input/textarea in the app.

### `.sr-only`

CSS, line 2078

> The screen-reader-only class. Same technique as .file-input-hidden above, and deliberately the same
> one: clipped rather than display:none, so the text stays in the
> accessibility tree. Sets no colour of its own, so it needs no entry in
> either dark-theme block.

### `input[type="checkbox"], .movecheck-box`

CSS, line 2084

> ONE CHECKBOX, EVERYWHERE.
> The app shipped two: every real <input type="checkbox"> (the privacy
> toggles, the club-module switches, the composer's "decorative image",
> publishNow/teamAuto/pinToday, the leaderboard hide-self row, the term-
> marks switch, the outward-share name row, the partner picker) was a
> NATIVE box tinted with accent-color:var(--energy), while the WOD
> builder's movement rows drew their own 18px brass .movecheck-box with
> an SVG tick. Two shapes, two sizes, two colours, for the same "this is
> on" - and the native one's rendering was the platform's, so it also
> differed between iOS and Android on the same screen.
> This rule is the single definition, and .movecheck-box is listed in it
> rather than kept as a second copy. appearance:none is what makes the
> native control stop drawing itself and take the same box.
> BUILT FROM TOKENS ONLY - --border, --surface2, --brass and the ink
> token .tag-brass already pairs with --brass (--avatar-ink) - so it
> themes itself and needs no entry in either dark block. That ink is also
> a real fix: .movecheck-box's tick was a hardcoded #1a1a1a, which on the
> LIGHT theme's dark --brass (#8a5d25) was near-black on brown.
> The tick is drawn with PHYSICAL border sides (right/bottom) on purpose:
> a logical border-inline-* would flip with this app's RTL direction and
> rotate into a mirror-image check.

### `.tag`

CSS, line 2122

> Generic small status pill for non-admin badges (challenge/event "joined",
> completed) - previously these overrode .admin-tag's background only,
> leaving its energy-orange text/border in place underneath a brass fill:
> a two-tone badge for a status with no admin meaning at all. .admin-tag
> itself now stays reserved for real admin-context labels ("ניהול").

### `.flex:not(.col) > .field + .field`

CSS, line 2130

> ...but only when the fields are actually stacked. The two-up form rows
> (`<div class="flex gap-10 field">` around two field() labels) make those
> labels flex-ROW siblings, and adjacent-sibling selectors don't care about
> layout direction - so the rule above was pushing the second of every
> side-by-side pair down by 10px and breaking their alignment.

### `.flex:not(.col) > .field`

CSS, line 2136

> Same two-up form rows as the comment above. Without this, a .field flex
> child has no flex-basis of its own, so its width is whatever its
> content (a datetime-local/number input, which the browser gives its own
> minimum rendering width for the native picker UI) refuses to shrink
> below - two of those side by side inside a narrow RTL modal add up to
> more than the row's available width, and the row does not wrap, so one
> side visibly overflows past the modal's edge instead of the two inputs
> sharing the row evenly. flex:1 shares the row; min-width:0 overrides
> the flex default of min-width:auto, which is what was refusing to
> shrink the input below its content size in the first place.

### `.tab-badge`

CSS, line 2151

> The composer trigger - was a plain .chip-btn, now the fake-input row
> every social feed uses for the same tap target: own avatar + a
> placeholder-styled label, full-width, left-aligned text (RTL: text
> starts at the trailing edge, same reading direction as a real input).

### `:root[data-gym-display="1"] body`

CSS, line 2158

> ===== מסך תצוגה במועדון (202609230005) =============================
> The wall screen. Every colour below is a token, so this themes itself
> and needs no copy in either dark block - the rule CLAUDE.md asks for.
> Sized in vw/vmin rather than px because the only thing that matters is
> how it reads from the far side of a room, on a screen nobody will ever
> zoom.

### `.streak-count`

CSS, line 2166

> ===== The social feed pass =========================================
> EVERY RULE BELOW IS BUILT FROM TOKENS (--surface, --surface2, --border,
> --steel, --chalk, --brass, --energy, --energy-text, --blue), which is
> why none of them is repeated in the two dark blocks further down: a
> colour that is a token themes itself, and a duplicate would be a second
> place to forget. The only literals here are geometry and alpha.
> =====================================================================

### `.streak-count`

CSS, line 2174

> The streak figure on "החברים הפעילים במועדון". It used to be a .mono
> span holding the WHOLE phrase, and .mono is `direction:ltr;
> unicode-bidi:isolate` - so "3 ימים ברצף" was laid out in an LTR
> paragraph inside an RTL row: the digit was flung to the far side of the
> Hebrew words with the gap between them, and at a streak of exactly one
> the string carried no digit at all. Only the NUMBER is monospaced now -
> digits are what .mono is for - and the words around it stay in the
> document's own direction.

### `@keyframes pullSpin`

CSS, line 2185

> Pull to refresh. Height is written by the touchmove handler, never by a
> render; data-ready flips once the pull passes the trigger distance.

### `@keyframes skeletonShimmer`

CSS, line 2190

> Skeleton blocks. One rule for all six shapes the loading card uses, and
> the shimmer is behind a reduced-motion guard like every other animation
> in this file.

### `.invite-print-card`

CSS, line 2211

> ---- The printable joining sheet -----------------------------------
> The box owner's objection to the invite flow was that a 48-character
> hex code "cannot be printed on a flyer". src/club.js's staff link card
> renders [data-invite-print] - a QR, three instructions and the code as a
> fallback - and window.print() is the whole delivery mechanism. No popup
> (a blocker eats it), no generated PDF, no download.
>
> The card is in the normal document flow but visually hidden on screen,
> because a print stylesheet cannot reveal markup that was never
> rendered. clip-path rather than display:none: a printer must be able to
> lay it out, and display:none in the base state is not reliably undone
> by a print media block in every engine.

### `html`

CSS, line 2225

> Hide the whole app, then re-show the sheet. visibility (not display)
> is what makes this reliable: it inherits, so one rule on <body> hides
> every screen surface at once - the nav, the overlays, the rest of the
> Manage screen - and a descendant can turn it back on without any of
> its ancestors having to be individually exempted. The card is then
> lifted to the top-left of the page so it does not print in whatever
> gap the hidden layout left behind.

### `html`

CSS, line 2232

> Live bug hunt round 5 (2026-09-11): html,body{...background:var(--bg)}
> (this file's own base rule) means BOTH inherit the app's live theme
> background - the default ships dark navy. This block only ever reset
> body's, so html stayed navy under print. visibility:hidden preserves
> the hidden app's full layout height (deliberately, so it inherits -
> see this block's own comment above) rather than collapsing it, so a
> real invite-management screen printed a solid navy band across the
> card's own page plus one or two more 100%-navy pages after it -
> confirmed live via an actual print-to-PDF render, not just computed
> styles. A coach's front-desk flyer print wasted ink/paper on pages
> that look like the app crashed.

### `background:var(--p-ffffff)`

CSS, line 2252

> Printed on white paper with black ink regardless of the app's own
>  dark theme, and stated explicitly: a dark-themed card would come out
>  of the printer as a solid black page, and a QR needs dark modules on
>  a light ground to scan at all.

### `.invite-print-code`

CSS, line 2264

> Q-37: the 8-character code, large enough to read off the wall and type.

### `.join-qr-wrap`

CSS, line 2269

> ---- Joining with the short code (Q-37) ------------------------------
> The staff card (club.js linkToolHtml), the code screen a link opens in a browser and the installed
> app's join field (connect.js). Sizes are for older members: the code is the largest text on the
> screen, and it is two groups of four that wrap onto two lines rather than overflow at 200% text.

### `#connectBody .text-input:not(.join-field)`

CSS, line 2294

> Q-38b: every field in the connect dialog (sign-up, login, forgot) is at least 48px tall with 17px text.

### `.join-paste`

CSS, line 2298

> Q-70: the first run's paste button, the recovery card (username + code) and its nudge on רישום.

### `#settingsGearBtn`

CSS, line 2314

> Q-43a: the header is the logo and one 44px gear; on a scene screen the grid is spacer / logo / gear.

### `.install-card`

CSS, line 2317

> Q-49: the install card (compact, folded) and the join card.

### `.segmented-opt, #themeRow [role="radio"], #textScaleRow [role="radio"]`

CSS, line 2334

> At large text a segmented option wraps its word instead of being cut.

### `.settings-advanced`

CSS, line 2337

> Q-61: מתקדם is a card; its summary is a row (title + chevron, turns when open); its sections sit inside the
> same card, separated by a line, with no card of their own.

### `.settings-more > summary`

CSS, line 2347

> Q-61: a long explanation is one short line and a "פרטים" disclosure.

### `:root`

CSS, line 2351

> Approved immersive composition — shared by the existing render paths.

### `.scene-page`

CSS, line 2353

> THE SAME REDUCTION THE ADD SCREEN ALREADY HAD, on the three screens that
> were left out of it. Real-phone report: "the scene photo still takes
> almost half the screen on the workouts library, progress and calendar
> tabs". Measured at 390x844, before: Library 370.5px (43.9% of the
> viewport), Calendar 353.6px (41.9%), Progress 336.7px (39.9%) - and Add,
> after its own fix, 388px, which is why Add was the one that stopped
> being reported.
> The method is Add's, not a new one: keep the composition, take the
> percentage down one step, and leave everything that is positioned off
> --scene-photo-height (the title block, the sheet's own min-height, the
> media crop) to follow it, which they all already do. Add's fix took
> 56svh -> 46svh, a factor of 0.82; the same factor on these three is
> 34svh/33svh/31svh, which lands them at 303/287/278px - a third of the
> viewport rather than a half, with the photo still the first thing on the
> screen and the sheet still meeting it at a rounded edge.
> Add is deliberately still the tallest scene (it is the screen whose own
> mockup pass set that height) and is untouched here.

### `.scene-page--library`

CSS, line 2371

> PER-SCREEN, NOT ON THE BASE, even though all three values move together:
> .scene-page's own 42svh is also what Community, the Medals overlay and
> the first-run welcome scene inherit, and none of those was reported or
> re-measured here. Library gets an explicit rule of its own for the same
> reason - it used to be the one screen with no override at all, i.e. the
> base value by accident rather than by decision.

### `.scene-page__media::after`

CSS, line 2381

> Q-62: the photo layer is its own box, as tall as before, and covers it: sized by height alone, a portrait photo
> came out narrower than the phone and left a blurred strip (a vertical seam) on each side.

### `body[data-scene] .cal-cell.selected .cal-daynum`

CSS, line 2396

> THE APP'S PRIMARY ACCENT, NOT A SECOND RED. Real-phone report: "today in
> the calendar uses a red circle - use the primary accent instead". Today
> is the selected day whenever the screen is opened, so this rule is what
> paints it. #d92f2b is --club-coral-strong, a literal that predates the
> token and is a different red from --energy, the coral this app uses for
> every other active/primary state; two reds a few pixels from the coral
> bottom-bar tint read as two systems.
> var(--energy) BY NAME, and deliberately not var(--club-coral), which
> would have looked like the same thing and is not: the token block
> declares `--club-coral: var(--energy)` with a comment explaining that it
> is an alias precisely so there is one coral - and then a later
> `:root{ --club-coral:#f0443e; }` in the immersive-composition block
> overrides it back to a literal. Measured, not read: an earlier draft of
> this rule used --club-coral and painted rgb(240,68,62) where --energy
> resolves to rgb(232,93,61). Naming --energy is the only form that cannot
> be quietly redefined out from under this rule.
> The number goes to --avatar-ink, this file's own existing answer for
> text on an --energy fill (see the Add screen's save button): measured
> 6.72:1 in light and 5.38:1 in dark against the real token values, where
> white-on-energy is 2.83:1 and would have failed AA outright.

### `.log-row > .flex`

CSS, line 2428

> Reported directly: the exercise name/icons wrapped onto a second line
> mid-row instead of staying on one. flex-wrap:wrap was masking the
> real fix (nothing here could shrink below its own content size,
> the classic flexbox gotcha - flex items default to a content-based
> min-width, so once the row's total content exceeded the available
> width, wrapping was the browser's only way to fit it, landing icons
> and text on two misaligned lines). min-width:0 on both halves lets
> them actually shrink; the name itself gets real ellipsis truncation
> instead, so a long exercise name shortens with "…" and the
> edit/delete buttons never lose their 44px targets to make room.

### `html:has(body[data-scene]), body[data-scene], body[data-scene]::before`

CSS, line 2441

> One continuous page colour under every scene tab, down to the nav.
> html and body stayed var(--bg), a lighter navy in dark, which showed
> as a band wherever the sheet did not reach: the iOS rubber-band at the
> bottom, Safari's toolbar collapsing past the 100svh scene, and the
> status bar scrim (body::before) content scrolls under in the installed
> PWA. The ground is what the sheet itself paints at its bottom edge: the
> glass sheet (body[data-scene] .scene-page > .scene-sheet, further down)
> over the scrim's last stop, var(--club-navy). Club keeps its opaque
> var(--club-paper) sheet (it had it before it was a scene; the glass
> would show the red logo-wall photo through the feed), so its ground is
> that. :has() on html keeps Settings and the solid screens on var(--bg).

### `.scene-page--community [data-club-form="ann"] .save-btn`

CSS, line 2460

> The club's publish button is the app's primary .save-btn; only two
> things are narrowed for it. Ink is the semantic --on-energy (5.49:1 on
> --energy, higher on the gradient's lighter top) instead of the literal,
> and the glow is .chip-btn.primary's, the other primary action inside a
> sheet: the base .save-btn glow is sized for the fixed bottom CTA and
> bled 26px into the cards around a button in the page flow.

### `.scene-page--community`

CSS, line 2496

> Q-62: the club scene shows the wall's painted "האימוניה" whole. The earlier framing started below it, and
> at the photo layer's own height it became a crop of bare red wall that cut the wordmark. At 600px tall the
> wordmark (x 42-74%, y 11-28% of the frame) is about 290px wide; at 58% it sits whole on a 320-480px phone,
> just under the header (y 66-168).

### `#achievementsOverlay .scene-page > .scene-sheet`

CSS, line 2546

> THE MEDALS SHEET STOPS BEING TRANSLUCENT. Real-phone report: "the medals
> screen uses a dark mustard background with grey text that is hard to
> read". Neither half is a colour choice anybody made - the "mustard" is
> assets/club-photos/achievements-plates.jpg (a wall of bronze and gold
> plates) showing through, because the medals overlay renders a
> .scene-page inside the modal while body[data-scene] is still set by
> whichever tab is behind it, so it picks up
> `body[data-scene] .scene-page > .scene-sheet{background:rgba(255,253,248,.88)}`
> - a translucency tuned for a sheet sitting over a scrimmed photo band,
> not over a full-bleed photo of metal. And the "grey text" is
> .medal-rule's own var(--steel), which is a perfectly good 6.1:1 on the
> opaque surface it was measured against and something far less than that
> over a photo, where the effective background is whatever pixel is under
> each glyph and no ratio can be computed at all.
> var(--surface) is the app's ordinary card surface and is defined ON
> .scene-sheet itself (white in light, #1F3057 in dark - see that rule's
> token block), so this is the normal surface by name, opaque, in both
> themes, with no new literal and no dark-theme twin needed. Contrast on
> it is then a number again: 6.12:1 light, 6.15:1 dark, measured off the
> real tokens and asserted from rendered pixels in
> scripts/browser-check/training-log-polish.mjs.
> backdrop-filter goes with it: blurring what is behind an opaque surface
> is pure cost.
> One selector, and an ID one: the overlay is a child of <body>, so no
> `#achievementsOverlay body[...]` form can ever match. (1,2,1) beats both
> the light (0,3,1) and the dark (0,5,1) translucency rules on specificity
> rather than on source order, so it cannot be lost by something being
> inserted after it.

### `@media(min-width:900px)`

CSS, line 2582

> Match the existing desktop shell's 560px reading column. Its save
> action stays in that column in both two- and three-column layouts.

### `.scene-page--add`

CSS, line 2588

> ==== "Navy Stripe" direction — Add screen only (2026-09) ==============
> Approved after several rounds of interactive mockups (glass, bold
> contrast, HUD, holo-chrome, brutalist, then a synthesis of the real
> live app's own navy/coral/red-white-stripe identity with glass depth
> and motion pulled from those studies). Scoped to Add
> (.scene-page--add / body[data-scene="scene-page--add"]) only - the
> other scene screens (Calendar/Progress/Library/Community) were never
> part of this exploration and keep their existing tuned treatment
> until/unless the same direction is approved for them too.
> Selectors here are deliberately over-specific (repeating
> .scene-page--add, using the body[data-scene=...] attribute form)
> because several earlier passes already layered multiple competing
> .scene-sheet/#bottomBar .save-btn rules at lower-but-tied specificity
> earlier in this file - see :root .scene-page > .scene-sheet above,
> and body[data-scene] #bottomBar .save-btn near line 1743. Matching or
> exceeding their specificity, not just appending after them, is what
> actually guarantees these win instead of depending on staying the
> last rule forever.

### `.scene-page--add`

CSS, line 2607

> Taller photo, lighter through the middle - kept Add-specific: the
> height is tuned by that screen's own mockup pass, and
> Calendar/Progress/Library/Community's shorter --scene-photo-height
> values (40svh/38svh/etc.) came from an earlier, separately-approved
> VISUAL_QA_PROTOCOL.md pass this change isn't meant to relitigate.
>
> UX review, finding 3: this was clamp(360px, 56svh, 500px), which at
> 390x844 resolves to 472.6px - the tallest photo zone in the app by
> about 100px, since every other scene sits at 38-42svh + 16px. Measured
> on that viewport, with one set already logged for the day (the
> ordinary state a member returns to, where the day-summary card and its
> row sit above the picker), .exercise-select - the movement picker,
> which is the entire point of the screen - landed at y=663-712 while
> #bottomNavWrap starts at y=706: the control was partly behind the
> fixed save bar on arrival, and had to be scrolled to before it could
> be used.
>
> 46svh keeps Add the tallest scene on purpose - 388px at 844 against
> 370.5px for the base scene, so the Navy Stripe hero composition is
> still Add's own and the other scenes are untouched - while putting the
> picker fully clear of the bar without scrolling. The clamp floor and
> ceiling move with it, keeping the same ratio to the svh term as
> before.

### `.scene-page--add:has(.pick-hero)`

CSS, line 2631

> Q-53b: before a movement is chosen the photo was half the screen and pushed the primary button down.

### `body[data-scene] .scene-page > .scene-page__scrim`

CSS, line 2634

> The lighter scrim itself DOES extend to every scene, not just Add -
> the original darkened to .62 opacity by the halfway point on every
> scene screen (they all shared the one catch-all scrim rule above),
> so whichever screen this was first reported on ("the photo is almost
> not visible"), the same defect was sitting on all of them. Comes up
> to real darkness only in the last ~15%, right where each screen's
> sheet overlaps its own photo. body[data-scene] prefix, not just
> .scene-page - the plain .scene-page > .scene-page__scrim form
> (specificity 0,2,0) is actually WEAKER than the existing
> :root[data-scheme="dark"] .scene-page__scrim rule above (0,3,0), so
> without it this would silently lose in dark theme specifically,
> exactly the theme this was reported against - caught by computing
> specificity, not by trusting source order alone.

### `body[data-scene] .scene-page > .scene-page__scrim`

CSS, line 2647

> The coral radial-gradient glow this used to also carry is removed -
> reported directly (a screenshot of a warm/reddish tint still visible
> behind the stat cards, after the ambient photo layer itself was
> already removed). It wasn't the ambient layer bleeding through a
> second time; it was this scrim's OWN added glow, bleeding through
> the translucent glass sheet near the photo/sheet seam. Plain
> darkening gradient only now, same as before any Navy Stripe color
> was added to it.

### `body[data-scene] .scene-page > .scene-sheet`

CSS, line 2659

> Real, measured glass - not a token swap - extended to every scene
> (was Add-only on first ship). Same values everywhere: they were
> never actually about Add's specific content, only about "translucent
> coral/navy/cream + nested opaque cards," which is identical on every
> scene screen. .68 opacity chosen the same way the CTA below was:
> computed contrast, not eyeballed. Light theme's .88 (vs. dark's .8) -
> a light ground makes translucency read very differently, measured
> against real rendered pixels rather than assumed safe just because
> dark passed. Unguarded = light default, dark = the guarded override
> below (this file's own established convention) - and
> body[data-scene] .scene-page, not just .scene-sheet, because the
> plain form is specificity 0,3,0, weaker than :root .scene-page >
> .scene-sheet{background:var(--club-paper);} above at the same 0,3,0
> - tied specificity means source order decides, which is fragile the
> next time something gets inserted after this block. This form is
> 0,3,1, which wins outright.

### `:root[data-scheme="dark"] body[data-scene] .scene-page > .scene-sheet`

CSS, line 2678

> Dark-theme override - specificity here (0,5,1) exceeds the light rule
> above via the extra :root[data-scheme="dark"] compound, not source
> order.

### `.stripe-ribbon`

CSS, line 2685

> The red/white stripe as a real UI element (this app's own identity,
> not photo content) - a soft rounded ribbon, no sharp corners.
> 6px + 10px margin, not the mockup's 8px + 16px: at the mockup's sizing,
> first-run-sequence.mjs's S2 check ("the tour card is above the fold on
> a 390x844 screen") failed - the extra ~14px pushed the tour card 7px
> past the fold. Sized down instead of adjusting spacing further below,
> since this ribbon is the new element on the screen.

### `body[data-scene="scene-page--add"] #bottomBar .save-btn`

CSS, line 2698

> The last remaining fully-solid fill on this screen. Light and dark
> need OPPOSITE text colors on the identical translucent-coral idea,
> not the same rule twice with a color swap - computed both rather
> than assuming: on a light/cream ground, coral-over-cream stays pale
> (a=.75 measured ~8.7:1 for dark text, ~2.2:1 for white - white fails
> outright), the reverse of dark theme's navy ground (where the same
> idea measured ~3.9:1 for dark text, ~4.6:1 for light - dark barely
> fails, light clears). So: light theme keeps #1a0d08 dark text (this
> app's own existing convention for text-on-energy elsewhere) at .75
> opacity; dark theme (below) uses light text at .68, per the earlier
> ship.

### `body[data-scene="scene-page--add"] #bottomBar .save-btn`

CSS, line 2709

> Q-53b: was a translucent coral "glass" fill (.75 light, .68 dark) that read as a disabled button. The
> primary is solid at full strength on every screen, in both schemes.

### `html[data-layout="desktop"][data-staff="1"] .app-shell`

CSS, line 2715

> ===================================================================
> THE DESKTOP STAFF SHELL (2026-09-18)
> ===================================================================
> Three columns for gym staff at a real desktop, and nothing else. Every
> rule below is prefixed html[data-layout="desktop"][data-staff="1"] -
> both attributes, always, with no exceptions - and that prefix is the
> whole safety argument, pinned by a test that walks this block and fails
> on any selector missing either half:
>
> * A PHONE matches nothing. data-layout is only written when
>  (min-width: 1024px) AND (pointer: fine) both hold.
> * A MEMBER AT A LAPTOP matches nothing. They carry data-layout and
>  never data-staff, and there is deliberately no rule keyed on
>  data-layout alone. Their sidebar, their 560px logging column, their
>  940px table surfaces and their context column are the ones the
>  ≥900/1200/1280 blocks above already gave them, untouched. The CSS
>  comments in those blocks argue at length that the logging column
>  must never change width at any breakpoint, and rule (1) there still
>  holds here: THE CENTRE COLUMN BELOW IS NOT THE LOGGING COLUMN. It
>  is #app on one tab - the staff home - and every other tab renders
>  at exactly the width it did before.
>
> NO NEW COLOURS. Every value below is an existing token (--surface,
> --border, --steel, --chalk, --brass, --teal, --shadow-card...). That is
> not decoration: those tokens are already redefined for both dark
> mechanisms at the top of this file, so this shell follows the theme in
> both of them without a single rule of its own. There is nothing here to
> duplicate into the prefers-color-scheme block or into
> :root[data-scheme="dark"], because there is no hardcoded colour to go
> stale in either. The one previous attempt at this feature shipped 23
> hardcoded hex values and no dark half at all.
>
> FONTS: unchanged. The app's own self-hosted stacks apply as they do
> everywhere else; this block sets no font-family.
> ===================================================================

### `max-width:1680px`

CSS, line 2751

> Wider than the member shell's 1440 cap because there are three real
> columns here rather than two and a sometimes-third, and aligned to the
> top rather than centred so the rail does not float.

### `html[data-layout="desktop"][data-staff="1"] .desktop-sidebar`

CSS, line 2756

> THE RIGHT-HAND RAIL. inset-inline-start is the RIGHT edge in this
> document (dir="rtl"), written logically rather than as `right` so a
> Latin locale would flip it correctly instead of needing this found and
> reversed by hand. Sticky rather than fixed: it scrolls with a long page
> until it reaches the top, which keeps it inside the shell's own grid
> instead of floating over it.

### `.backup-actions`

CSS, line 2767

> ---- Audit 2026-11 fixes ----

### `.backup-actions`

CSS, line 2768

> 8: backup actions are real buttons, export first.

### `.btn-secondary`

CSS, line 2773

> Q-62: one secondary button for anywhere a screen already has its primary.

### `#welcomeOverlay .scene-page__intro`

CSS, line 2775

> 9: the welcome title and subtitle get their own dark scrim, so they
> read on any part of the striped photo, in either theme. White on this
> panel over pure white is about 7:1.

### `#welcomeOverlay .scene-page__intro`

CSS, line 2781

> Anchored by its BOTTOM edge just above the sheet, so a title that wraps
> to two lines grows upward over the photo instead of under the sheet.

### `.welcome-usage-note`

CSS, line 2784

> 12: one line on usage counting.

### `@media (min-width:900px)`

CSS, line 2788

> 10: on a desktop the welcome sheet stands on an opaque backdrop - the
> half-visible app behind it, with its sidebar text clipped, read as a
> broken layout.

### `.report-row`

CSS, line 2794

> 14: at 390px a category row wrapped "ימים" onto its own line and the
> "לפני 50 ימים" badge onto two. The counts and the badge now keep their
> words together, and the pair moves under the name when it must.

### `#settingsBody [data-action="edit-user-name"]`

CSS, line 2800

> 16: the profile edit button was a 30x30 target.

### `<div id="stepperLive" class="sr-only" aria-live="polite" aria-atomic="true">`

HTML, line 2806

> Bigger and more explicit on purpose: an in-place reload doesn't always
> fully swap the service worker on an installed/standalone PWA (iOS in
> particular), so the copy tells the user the reliable fix — close and
> reopen the app — rather than implying a tap alone is enough. Tapping
> still fires the same SKIP_WAITING handshake as a bonus shortcut.

### `<div id="stepperLive" class="sr-only" aria-live="polite" aria-atomic="true">`

HTML, line 2811

> Q-54: a button inside a status region, not a button that claims role=status (it then stops being a button).

### `<div id="stepperLive" class="sr-only" aria-live="polite" aria-atomic="true">`

HTML, line 2812

> Q-54: stepper changes are announced here (app.js announceStepper).

### `<div id="updateBannerRegion" role="status" aria-live="polite">`

HTML, line 2814

> Q-63: the banner sits below the header, not over it - it covered the הגדרות gear.

### `<div id="loading" class="boot-splash" role="status" aria-live="polite">`

HTML, line 2822

> The two "add to home screen" banners used to live here, as their own
> position:fixed;bottom:0 elements. They are children of #bottomNavWrap
> now, docked just above .bottom-bar - see the UX-audit comment on
> .install-dock in the stylesheet for why.

### `<div id="loading" class="boot-splash" role="status" aria-live="polite">`

HTML, line 2826

> svh, not dvh: reported live as a jump specifically "getting in the
> app" - this loading screen is exactly what's on screen during that
> moment, and dvh recomputes as the mobile browser's chrome animates,
> which is common right as a page first loads/navigates. Same fix,
> same reasoning as the .scene-sheet/body dvh fix earlier - this
> instance was missed then because it isn't a scene page.

### `<div class="boot-photo" aria-hidden="true">`

HTML, line 2833

> Q-56: the first paint is the רישום screen's own photo and title, in the page itself, instead of a small
> line of text until app.js has run (LCP was the photo painted after boot). Hidden from screen readers, which
> hear the status line below and then the real heading.

### `<div id="appShell" class="app-shell">`

HTML, line 2842

> Plain block below the desktop breakpoint (#appShell/#desktopSidebar's
> CSS rules are entirely inside the @media (min-width:900px) block, see
> .app-shell/.desktop-sidebar below) so nothing here changes the mobile
> layout. At the wide breakpoint this becomes a persistent sidebar
> (the CSS alone decides which nav surface shows - no JS branching -
> the same way this app already handles the light/dark theme split
> through CSS layering rather than a JS check); its content is
> rendered by renderDesktopSidebar() (app.js), from the exact same
> getNavItems() registry the mobile nav menu reads, deliberately
> without the tabAddBtn/etc ids (avoiding duplicate DOM ids - the
> mobile copy keeps them, this one uses data-tab alone, which the
> click delegator already reads).

### `<header class="header" aria-label="כותרת האפליקציה">`

HTML, line 2857

> Q-43a (owner approved 2026-11-18): the header is the logo and one gear. The ☰ menu, the medals icon,
> the what's-new sparkle and the greeting block are gone: Settings, help and feedback are behind the gear,
> medals are on התקדמות, and what's new is a dot on the gear plus one toast per version. The old actions
> (open-nav-menu, open-notifications) still work for any link that uses them.

### `<button id="settingsGearBtn" data-action="open-settings" class="icon-chip icon-chip-steel" style="position:relative; flex-shrink:0;">`

HTML, line 2863

> Q-49: the gear carries its word, "הגדרות", visible, under the icon.

### `<div class="modal-overlay" id="navMenuOverlay" data-action="close-nav-menu" role`

HTML, line 2876

> Full-page nav menu, replacing the old top tabbar. Reuses the existing
> .modal-overlay/.modal-sheet dialog pattern (see #pickerOverlay below)
> with the same override convention onboarding/celebration already use
> for a non-bottom-sheet presentation, just pushed further (edge to
> edge, no rounded top corners) since this is the first "true full
> page" dialog in the app rather than a centered card. The 5 row
> buttons keep the old tabAddBtn/tabHistoryBtn/tabCalendarBtn/
> tabWodBtn/tabCommunityBtn ids deliberately - dozens of existing tests
> click them directly and don't check visibility, so this is a
> zero-test-edit way to keep every one of them passing. Content is
> rendered by renderNavMenuList() unconditionally on every render()
> call (see app.js), the same "always regenerated, just glued
> somewhere else" treatment renderSettingsBody() (below) relies on
> too.

### `<div class="modal-overlay" id="settingsOverlay" data-action="close-settings" rol`

HTML, line 2902

> Settings screen, reachable from the nav menu's settings row. Same
> full-page pattern as navMenuOverlay above; content comes from
> renderSettingsBody() (app.js) - a straight regroup of what used to be
> renderFooter()'s markup (same elements, same data-actions, same ids)
> into labeled sections instead of one long stack of links.

### `<div id="installBanner" class="install-dock" role="status" style="display:none;">`

HTML, line 2920

> Custom "add to home screen" banner. Chrome/Android defer their native
> install prompt to us via beforeinstallprompt (see app.js); iOS Safari
> never fires that event, so this banner just never shows there.
> Distinguished from #updateBanner by the brand stripe instead of the
> solid energy color, and steps aside if an update banner is showing
> (see showUpdateBanner in app.js).
>
> Same id and the same two data-action hooks on the same two buttons -
> showInstallBanner()/dismissInstallBanner()/installApp() (app.js) and
> the beforeinstallprompt/appinstalled listeners are untouched; they
> only ever read/write banner.style.display, and "block" still means
> shown here exactly as before. What changed is WHERE this lives: an
> ordinary in-flow child of #bottomNavWrap rather than a position:fixed
> element of its own. See .install-dock in the stylesheet.

### `<div id="iosInstallBanner" class="install-dock" role="status" style="display:none;">`

HTML, line 2954

> iOS Safari never fires beforeinstallprompt, so #installBanner above
> never appears there — this is a separate banner (own show/dismiss,
> see maybeShowIOSInstallBanner()/dismissIOSInstallBanner() in app.js)
> with instructions instead of a native install button, since there is
> no deferred prompt to trigger on iOS. Same .install-dock treatment,
> for the same reason.

### `<div class="install-dock-line">`

HTML, line 2962

> F-024 (3.17.1): on the log screen the dock is this one line, so it never sits over the log controls
>    (app.js syncIOSInstallDock). "איך מתקינים?" opens the full two steps below.

### `<div id="iosInstallSteps" style="font-size:var(--fs-2); color:var(--chalk); line-height:1.55; margin-bottom:12px;">`

HTML, line 2981

> F-001: the two steps, in order. Step one moves whatever is logged in this tab; step two
>    installs. The installed app offers the import on its first launch (app.js
>    maybeOfferFirstImport).

### `<div id="iosInstallHow" style="color:var(--steel);">`

HTML, line 2992

> Q-52: the steps for THIS browser, from the one install-help component (src/connect.js, haimuniaInstall).

### `<div style="font-weight:600; font-size:var(--fs-2); color:var(--steel); margin-bottom:12px;">`

HTML, line 2995

> ONE LINE, and only here. This banner is the app's only install hint
>    on iOS, and maybeShowIOSInstallBanner() (app.js) already shows it
>    exclusively on an iOS device that is NOT running standalone - which
>    is exactly and only the population this sentence is true for, so it
>    needs no gate of its own and must not be copied onto the
>    Chrome/Android banner, where it would be false.
>
>    It is here because iOS withholds the Push API outside an installed
>    app entirely. Without this line the sequence a member meets is: no
>    notifications ever arrive, they go looking, and the settings panel
>    tells them (notifPushUnsupportedReason) what this banner could have
>    told them before they went looking. Data eviction is still the
>    banner's headline argument; notifications are the second one, and a
>    second one is all this is - no new control, no new dismissal, no
>    new state.
>
>    Both colour and spacing come from tokens already on the two lines
>    above, so it themes itself in light and dark with no new rule in
>    either of the two dark blocks.

### `<div id="appToastDock">`

HTML, line 3022

> The save/undo toast is painted in here by render() (app.js), not into
> #content, so that it is positioned against this wrapper rather than
> against the viewport. See #appToastDock in the stylesheet for the
> measured reason. Empty - and therefore zero-height - whenever there
> is no pending toast.

### `<div class="modal-overlay" id="clubLineOverlay" data-action="close-club-line" role="dialog" aria-modal="true" aria-labelledby="clubLineTitle">`

HTML, line 3038

> Q-68: one optional line on a shared post (app.js openClubLineSheet).

### `<textarea id="clubLineInput" class="text-input club-line-input" rows="2" maxleng`

HTML, line 3049

> A two-row field that wraps, so the whole line is readable at large text; Enter saves (app.js), and
>    cleanLine (src/club.js) makes it one line.

### `<div class="modal-overlay" id="dateSheetOverlay" data-action="close-date-sheet" role="dialog" aria-modal="true" aria-labelledby="dateSheetTitle">`

HTML, line 3061

> Q-60: the app's own date sheet (app.js openDateSheet), for רישום and אימונים.

### `<svg style="position:absolute; width:0; height:0; overflow:hidden;" aria-hidden="true">`

HTML, line 3146

> Medal glyph/gradient sprite sheet. Shapes are built from the gym's own
> mark files (assets/mark.png, icon-barbell.png) rather
> than a generic medal icon, so an earned badge reads as "this box's".

### `<div class="modal-overlay" id="feedbackOverlay" data-action="close-feedback" role="dialog" aria-modal="true" aria-labelledby="feedbackTitle">`

HTML, line 3238

> The feedback box (src/feedback.js, 3.12.0): also what the menu's "תמיכה ודיווח על תקלה" opens (Q-27). modal-overlay > modal-sheet > modal-head + modal-list.

### `<div class="modal-overlay" id="connectOverlay" role="dialog" aria-modal="true" aria-labelledby="connectTitle">`

HTML, line 3251

> Connected mode (src/connect.js). Built from the same sheet parts as the feedback box.

### `<div class="modal-overlay" id="firstImportOverlay" role="dialog" aria-modal="true" aria-labelledby="firstImportTitle">`

HTML, line 3264

> F-001, step 2: the installed app's first launch with an empty log offers the import before
> anything else (app.js maybeOfferFirstImport). Same sheet parts as the transfer dialog.

### `<div class="join-lead">`

HTML, line 3272

> Q-42: the guided first run, step 1 of 3 (transfer, then the join code, then the account).

### `<div id="firstImportSignIn" hidden style="margin-top:14px; padding-top:12px; border-top:1px solid var(--border);">`

HTML, line 3279

> Q-52: an iPhone keeps the home-screen app's storage apart from Safari's, so a club sign-in made in Safari
>    is not here. Said once, with the way to sign in right there (shown on iOS only, app.js).

### `<div class="modal-overlay" id="transferOverlay" role="dialog" aria-modal="true" aria-labelledby="transferTitle">`

HTML, line 3289

> Transfer code (src/transfer.js): same sheet parts as the connect and feedback dialogs.

### `<div class="flex items-center gap-10">`

HTML, line 3325

> Q-62: a fifth line, in the same style, for the מועדון tab; the four above are the owner's, word for word.

### `<script defer src="./src/boot-guard.js">`

HTML, line 3379

> `defer` on every one: they download in parallel and run in document
> order after parsing. safe-helpers first, because everything below binds
> its helpers; app-config before app.js, which reads the brand from it.
> theme-init.js stays synchronous in <head> on purpose: it sets the theme
> before first paint.

