# Validation report

codename design system 1.0.0 · 19 December 2026 · Windows x64

This is a historical Windows run. See [testing](testing.md) for current commands and the [test suite audit](test-optimization.md) for subsequent measurements.

## Standard and Compact verification

The current product offers Standard and Compact. A saved density that is no longer supported resolves to Standard before the first sidebar measurement.

| Browser project | Site and dashboard | Design preview | Local integrations |
| --- | ---: | ---: | ---: |
| Chrome for Testing | 302 | 7 | 4 |
| Microsoft Edge | 302 | 7 | 4 |
| Firefox | 278 | 6 | 4 |
| WebKit | 278 | 6 | 4 |

- **Build and workflows.** The production build, 60 workflow tests and 1,202 Playwright cases passed. The generator checked 174 foundations and roles and 48 paired colors. The style checks covered 92 interface files and 154 contrast combinations.
- **Firefox.** One check in the four-browser run timed out during browser context setup, before opening the page. The confirmation case passed three isolated repeats. The Firefox dashboard result above comes from a separate full run with the same 278 cases, assertions and timeouts. An earlier pass caught a partly clipped last Settings tab. The list now keeps that tab clear of its scrolling edge.
- **Floating controls.** [Overlay tests](../tests/overlays.spec.ts) check both densities, 320px and 1440px widths, keyboard dismissal, accessible descriptions, focus return and the spacing of menus, tooltips and confirmations. The main suite covers Operations, Finance and admin users in light and dark, expanded and compact desktop navigation and the mobile drawer.
- **Text resizing.** An extra Edge check exercised 72 confirmation layouts across all three profiles, both themes and densities, 320px, 768px and 1440px, and 100% and 200% root font sizes. Every dialog fit horizontally. Larger content scrolled within the modal.
- **Server.** Module verification, Go vet, all package tests and race detection passed. Statement coverage was 100% for workspace, 96.7% for Agent and 89.8% for composition. Ten shuffled race-test runs included workspace isolation, expired access, cancellation and interrupted reads. The Windows linker reported a nonfatal `_errno` import warning. The [Agent handoff](agent-architecture.md) distinguishes offline contracts from live integrations.
- **Performance.** The initial load budgets passed for 12 routes at 1440px and 390px, with three fresh contexts per case. Compressed JS and CSS peaked at 57 KiB for public pages, 190 KiB for Relay and 169 KiB for other dashboard views. Settings and emoji data stayed off the initial load. The largest median initial layout shift across 24 route and viewport combinations was 0.
- **Composition benchmark.** The median of three in-memory supplier preview runs was 151.7 µs per operation, 70,845 allocated bytes and 1,190 allocations. The benchmark measures validation and projection with fixture rows. It excludes inference, database and network delays.
- **Limits.** Tests used browser engines and simulated devices. Native mobile keyboards, assistive technology, live providers, real identity, database isolation and AWS inference still need validation before a pilot.

---

## Earlier design baseline

The following results describe the earlier build with three density choices, before the shared Agent contract. Keep these measurements for comparison.

The baseline covers the public site, dashboard, private design preview and Go packages at that point. The comparison build was captured from `440faf6` before the design changes. All accounts, messages, files, suppliers and financial data used in these checks were local test fixtures.

### Release results

The complete release run passed, including 1,166 Playwright tests, 58 workflow tests and the Go packages listed below. The original total includes eight retired integration checks. The tables below cover the retained suites. Performance measurements used the optimized production build. This run used the four configured browser projects with no retries. The integrations used local test accounts.

| Check | Result | Coverage |
| --- | --- | --- |
| `npm test` | 58 passed | Domain workflows, invalid commands, permissions and storage behavior |
| `npm run build` | Passed | Strict TypeScript, token and schema consistency, CSS guardrails, font notices and production bundles |
| `npm run test:server` | Passed | Go module verification, vet, tests and statement coverage |
| `npm run test:browser` | 1,128 passed | Public site, dashboard, interaction, layout, motion, accessibility and viewport tests |
| `npm run test:design` | 22 passed | Isolated catalog, module editor, access checks, invalid proposals, responsive controls and focus |
| `npm run test:integrations` | 8 Relay passed | Local Go sessions, live loopback messaging, read state, files, reactions and safe retries |
| `npm run perf` | Passed | Three fresh loads of each of 12 routes at two sizes. Checks compressed JS and CSS, fonts and on-demand code |
| Extra checks | Passed | Clean lockfile installation, npm audit, Go race detection and reachable Go vulnerability scan |

Run `npm run verify` from the repository root for the first seven checks. The [project instructions](../README.md#verification) cover setup and individual commands. Use the default demo environment without provider secrets or browser overrides. This run used Node v22.24.0, Playwright 1.65.2 and Go 1.27.5. The site build entry points remain the landing page, dashboard and demo authorization page. The editor and its fixtures build separately under the ignored test output directory.

### Browser and visual coverage

| Playwright browser | Main | Design | Connected Relay |
| --- | ---: | ---: | ---: |
| Chromium (Chrome project) | 294 | 6 | 2 |
| Microsoft Edge | 294 | 6 | 2 |
| Firefox | 270 | 5 | 2 |
| WebKit | 270 | 5 | 2 |

Each browser exercised procurement (Alex Morgan), finance (Kyle McCarthy) and admin (Kevin McCarthy) in light and dark, with expanded desktop navigation at 1440×920, compact navigation at 900×900 and the mobile drawer at 320×740. That makes 72 profile journeys. Extra native Chromium input and pixel comparisons run in Chrome and Edge. The Chrome project uses Playwright's Chromium channel. The Edge project uses the installed Microsoft Edge browser.

- **Layout.** Checked 320, 390, 768, 1024, 1440 and 1920 CSS pixels. The supplemental sweep covered 10 workspace routes in three densities at default and 200% root text size (360 combinations). The module preview passed 72 additional layout checks with long, unbroken labels. Another 58 Settings layouts covered five device, theme and density combinations. The landing, sign-in and contact surfaces passed 42 additional checks including landscape. On narrow views the category strip scrolls horizontally. Data tables may scroll locally. Currency remained readable in the sampled records.
- **Additional screen sizes.** A second Edge sweep checked 588 layouts across all three roles and densities at 320, 667, 768, 1024, 1536, 2560 and 3840px with 100% and 200% root text. It found no horizontal page overflow or split currency spans in the sampled routes. Another 96 cases crossed the drawer threshold while preserving the material filter, saved sidebar width and mounted workspace in all four browsers.
- **Typography and contrast.** Validated 163 foundation and role tokens, 44 light/dark color pairs, 91 interface files and 136 foreground/background combinations. Automated axe checks included WCAG A/AA rules through 2.2 and best practices. The extra scans found no violations in 44 public and workspace views, 23 Settings views and 12 contact and provider authorization cases. Contact and authorization were also checked with doubled text.
- **Interaction.** Checked keyboard navigation, dialog focus return, reduced motion, safe-area padding, orientation and touch sizing. In WebKit, 19 simulated viewport sizes and offsets were applied to Relay and the Agent editor in two states. The 18 user, theme and navigation combinations held the expected composer bottom edge with zero measured drift or page scrolling.
- **Animation.** One earlier Edge run paused the simulated clock before the Agent test observed a moving frame. The test now waits for the SVG path to change, then checks the size and containment throughout one full turn. It passed 20 consecutive Edge runs and the full matrix.
- **Portable examples.** The standalone design catalog worked offline in all four browsers. Example editing, search, permission denial, focus and dialog dismissal made no network requests. The product gallery switched between all 12 views in Chromium, WebKit and Firefox. Both files passed additional automated accessibility checks in Chromium at 320px and 1440px. These illustrative files are separate from the customer site.
- **Limits.** Browser automation cannot establish full WCAG conformance. Check screen readers, native keyboards on physical iOS and Android devices, real browser zoom and managed shop-floor hardware before a customer pilot. The fixture language is English and money is in USD.

### Production build performance

The [performance script](../scripts/performance.mjs) measured local production assets in Chromium 159.0.8154.6. It used 1440×900 desktop and 390×844 touch contexts with the same admin fixtures, on the same machine. Each build had three fresh loads of 12 routes at both sizes. The timing and initial asset tables use the median per route and size, then the median across matching samples. Each arrow runs from the original build to this change.

#### Initial assets

The median initial JS and CSS size fell by **32 KiB (16.1%)** on ordinary workspace routes and **44 KiB (18.9%)** in Relay. Public route code increased by 1 KiB. Public font downloads fell by 7 KiB.

| Pages | Median JS + CSS (KiB) | Median WOFF2 (KiB) | Largest JS + CSS (KiB) |
| --- | ---: | ---: | ---: |
| Workspace except Relay | 198.5 → 166.5 | 36 → 29 | 200 → 168 |
| Relay conversation | 232.5 → 188.5 | 36 → 29 | 234 → 190 |
| Landing and sign-in | 56 → 57 | 36 → 29 | 56 → 57 |

JavaScript and CSS represent the sum of locally gzipped files requested during initial load, rounded up per load. The WOFF2 column uses the actual file sizes. HTML, images, network headers and service calls are excluded. The budgets are 70 KiB for the public screens, 190 KiB for ordinary workspace screens, 210 KiB for Relay, 32 KiB for public fonts and 64 KiB for dashboard fonts. The build checks that the Settings panel and emoji data are absent from initial loads and that Relay code stays off unrelated pages.

#### Cost of opening features

An additional Edge session started in Finance, opened Material sourcing and quotes, visited Relay and its emoji picker, then Agent and Settings. It repeated this sequence in the same tab with browser caching enabled. This table counts each unique code file once, including the desktop animation worker. It shows the incremental JavaScript and CSS cost in KiB gzip.

| Step | Desktop | Phone |
| --- | ---: | ---: |
| Finance on entry | 199.2 → 167.7 | 196.1 → 164.6 |
| Opening Relay | 34.2 → 21.8 | 34.2 → 21.8 |
| Opening the emoji picker | 0.0 → 34.2 | 0.0 → 34.2 |
| Opening the account menu and Settings | 0.0 → 18.6 | 0.0 → 18.6 |
| Entire visit | 233.3 → 242.3 | 230.3 → 239.3 |

Opening every feature in that sequence cost **9.0 KiB more code** than before. Moving Settings and emoji data out of startup keeps the initial cost lower for users who never open them. The second pass introduced no new asset URLs. The local server did revalidate cached photos.

The six material photos totaled 315.4 KiB in both builds. The emoji font added 164.1 KiB on demand on Windows. Pages with identifiers load Geist Mono in addition to Geist, increasing the combined text font size on those screens from 36.0 to 51.3 KiB. Before deployment, measure image delivery and caching on the pilot network with the expected catalog size.

#### Rendering and interaction

| Layout | First contentful paint (ms) | Largest paint (ms) | Ready (ms) | Blocking (ms) | View switch (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | 158 → 130 | 158 → 130 | 182 → 144 | 20 → 0 | 8 → 8 |
| Phone | 140 → 114 | 140 → 120 | 161.5 → 128.5 | 10 → 0 | 8 → 8 |
| Combined | 152 → 128 | 152 → 128 | 171.5 → 135 | 14.5 → 0 | 8 → 8 |

Ready measures a route-specific element, the fonts and two animation frames. The script samples initial shifts and time over 50 ms in long tasks for a further 550 ms. The highest **initial layout shift sum** among the route medians changed from 0.0435 to 0. The updated layout reserves room for material photos and the direct notification route before mounting content. View switch covers eight finance or catalog tab changes per run, measured to the second animation frame. The shell must survive each switch.

These are local diagnostic measurements. They do not measure real-user Core Web Vitals, cellular latency, device power usage or server response time. Small time differences are sensitive to background load and frame scheduling. Size budgets and absence of unnecessary code are release gates. Timings are observations.

#### Routes

| Route | Desktop code (KiB) | Fonts (KiB) | Largest paint (ms) | Phone code (KiB) | Fonts (KiB) | Largest paint (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Landing | 56 → 57 | 36 → 29 | 100 → 164 | 56 → 57 | 36 → 29 | 88 → 64 |
| Sign-in | 56 → 57 | 36 → 29 | 76 → 68 | 56 → 57 | 36 → 29 | 88 → 72 |
| Finance | 200 → 168 | 36 → 52 | 180 → 152 | 197 → 165 | 36 → 52 | 172 → 132 |
| Sourcing | 200 → 168 | 36 → 52 | 208 → 172 | 197 → 165 | 36 → 52 | 168 → 132 |
| Purchase approvals | 200 → 168 | 36 → 29 | 156 → 132 | 197 → 165 | 36 → 29 | 144 → 124 |
| Purchase orders | 200 → 168 | 36 → 29 | 160 → 128 | 197 → 165 | 36 → 29 | 152 → 124 |
| Material quotes | 200 → 168 | 36 → 52 | 176 → 152 | 197 → 165 | 36 → 52 | 152 → 140 |
| Supplier directory | 200 → 168 | 36 → 29 | 152 → 128 | 197 → 165 | 36 → 29 | 132 → 108 |
| Notifications | 200 → 168 | 36 → 52 | 236 → 168 | 197 → 165 | 36 → 29 | 128 → 108 |
| Demo guide | 200 → 168 | 36 → 29 | 156 → 128 | 197 → 165 | 36 → 29 | 136 → 112 |
| Relay | 234 → 190 | 36 → 29 | 160 → 124 | 231 → 187 | 36 → 29 | 140 → 136 |
| Agent | 200 → 168 | 36 → 29 | 152 → 128 | 197 → 165 | 36 → 29 | 140 → 116 |

#### Landing page follow-up

The first three-load desktop comparison showed a slower largest paint for the updated landing page (100 to 164 ms). A separate 48-load check alternated build order for each pair in the same Chromium process. Each load used a fresh context. It kept all samples, including a 612 ms first launch of the original. The slowdown did not repeat.

| Layout | Loads per build | Median largest paint (ms) | Original range (ms) | Updated range (ms) | Median ready (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | 16 | 80 → 68 | 76–612 | 60–76 | 101 → 80 |
| Phone | 8 | 84 → 70 | 80–96 | 60–76 | 98.5 → 83 |

The repeated loads suggest the landing page remains within the same performance range. Use real network and field measurements before making speed claims.

#### Slower devices

In Edge, a separate check simulated 4× CPU slowdown, 80 ms latency and 6 Mbps download speed with the browser cache disabled. It used a 390×844 phone in Standard and a 1024×768 tablet in Floor, with touch and a 2× pixel ratio. Values are medians of three cold page loads per route and device. The observer sampled initial shifts and the part of each long task exceeding 50 ms through 1.6 seconds after the route became ready. Other browser checks ran on the same machine during the simulation. Use the timing results as a guide.

| Route | Phone largest paint (ms) | Ready (ms) | Blocking (ms) | Tablet largest paint (ms) | Ready (ms) | Blocking (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Finance | 1064 | 1080 | 385 | 1120 | 1148 | 428 |
| Sourcing | 1052 | 1073 | 361 | 1588 | 1132 | 382 |
| Relay | 1036 | 1033 | 189 | 968 | 1129 | 259 |
| Agent | 936 | 971 | 238 | 980 | 1013 | 262 |

The tablet check caught the sidebar widening from 240px to 272px after the first frame when Floor was saved. Applying the global style choice [before layout measurement](https://react.dev/reference/react/useInsertionEffect) removed that jump. The largest initial shift in the simulation went from 0.0198 to zero across all 24 follow-up loads. The main browser suite now checks the first six frames.

Startup still produced long tasks under throttling. On the first customer devices, profile login and initial rendering together with real responses. Pay particular attention to the size of the first data response, font and image loading, and the layout cost of tables.

### Repeated use

An Edge run measured 64 cycles through Finance, Notifications, sourcing, quotes, suppliers, orders, approvals, Agent, Relay and Appearance at each size. Both builds used the same local admin profile with reduced motion. The workspace stayed mounted. The check took 17 samples per size after garbage collection, with no page exceptions or increase in mounted elements or event listeners.

| Width | Live elements | Listeners | Original heap at 64 | Updated heap at 32 | Updated heap at 64 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1440px | 521 | 788 | 5899 | 5288 | 5460 |
| 390px | 506 | 624 | 5936 | 5366 | 5509 |

Heap is JavaScript memory in KiB. The measurements include browser caches and runtime effects. This short run helps catch repeated remounts and abandoned listeners. It cannot exclude longer-term retention or predict memory on a physical phone.

The updated build continued to **192 cycles at each size**. DOM node and listener counts stayed constant, with no page errors. The heap measured 5.57 MiB at 1440px and 5.59 MiB at 390px after the last cycle. Both sizes showed some heap growth after warm-up.

In six Edge samples of 3.2 seconds each, mutations on a settled desktop were limited to the animated Agent icon paths. The Finance page showed no idle layouts with reduced motion on desktop or with the mobile drawer closed. Temporary tests of CSS containment and an extra compositing hint on the icons showed no consistent advantage, so both experiments stayed out of the app.

### Server and supply chain

| Go package | Statement coverage |
| --- | ---: |
| `cmd/relay-local` | 0.0% |
| `composition` | 88.8% |
| `delivery` | 100.0% |
| `relay` | 71.4% |

The local Relay launcher has no direct Go tests. The connected Relay browser tests start it with a disposable database. The other packages have unit or handler tests. Race detection passed for all packages with tests on Windows x64 using Clang and cgo.

The in-process supplier preview took 146.1 µs per operation with 70,955 allocated bytes and 1,192 allocations (median of three runs). The benchmark exercises validation, authorization callbacks and projection against local fixture rows. It excludes database, network and model latency. Treat it as a baseline for future changes.

A clean install from the lockfile succeeded. The first Go scan reported 23 reachable advisories. After the [Go patch update](https://go.dev/doc/devel/release) and dependency updates, the [Go vulnerability check](https://go.dev/doc/security/vuln/) reported no vulnerabilities. The npm audit also reported zero known vulnerabilities at the time of this check. Continue monitoring dependency and runtime advisories. These checks cannot establish that the service is secure for customer data.

#### Reproduce the supplementary checks

Use a clean checkout with Node from `.nvmrc` and the Go toolchain specified in [go.mod](../apps/api/go.mod). Install the [browser and server prerequisites](../README.md#verification). Race detection needs a supported C toolchain. Vulnerability checks require network access.

```sh
npm ci
npm run verify
npm audit
go -C apps/api test -race -count=1 ./...
go -C apps/api run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...
go -C apps/api test -run '^$' -bench BenchmarkPreview -benchmem -count=3 ./internal/composition
```

The package scripts run the repeatable release matrix and load budgets. The side-by-side measurements, extended viewport sweeps, navigation endurance checks and offline file checks were additional local experiments during this change.

See [production MVP readiness](implementation-readiness.md) for the service boundaries, first pilot workflow and deployment gates.
