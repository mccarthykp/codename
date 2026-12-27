# Testing Codename

Use the least expensive layer that can observe a regression. Check the operation as the caller experiences it, including who can act, what changes durably and what stays private on failure. An HTTP stub can model a timeout. It cannot prove row isolation, a successful commit or the meaning of a SpiceDB permission.

See the [behavior ledger](test-coverage.csv) for individual contracts and the [audit and rollout report](test-optimization.md) for measurements, limitations and evidence. All commands below start in the repository root.

## First run

- Use Node from [`.nvmrc`](../.nvmrc), npm and the pinned Go toolchain in [go.mod](../apps/api/go.mod). The race detector needs a supported host and C compiler.
- Install native PostgreSQL server and client tools. Check `pg_config --bindir` for `initdb`, `pg_ctl` and `psql`. If only the client is on PATH, point `PG_BINDIR` at the server bin directory. On Linux install a versioned server package. Run as an ordinary user so `initdb` can create a private cluster. Leave any system database stopped or running as it is.
- Use a host with `tar` and permission to execute binaries from the temporary directory. The first service run downloads pinned Authzed archives for macOS or Linux on x64 or arm64, or Windows on x64. Docker, cloud accounts, provider keys, database URLs and customer data are unnecessary.
- Leave `DEMO_BROWSER_CHANNEL` unset. On Windows install stable Microsoft Edge for the fourth project. WebKit covers the browser engine. Physical devices and native software keyboards still need release testing.

```sh
npm run setup
npx playwright install chromium firefox webkit
npm run test:fast
npm run test:full
```

On a fresh Linux host use `npx playwright install --with-deps chromium firefox webkit`. For just the fast gate, `npx playwright install --only-shell chromium` suffices. The full command includes fast checks, so you can go straight to it. Each gate changes generated outputs. Use one working directory per simultaneous browser or coverage run.

## Local tiers

| Command | When to use it | Selection |
| --- | --- | --- |
| `npm run test:fast` | Before opening a PR or after a focused fix | `test:fast:go`, `test:fast:web` and `test:profiles`. Includes the full race-enabled service suite |
| `npm run test:full` or `npm run verify` | Before merging | All fast checks, every supported main browser, the design catalog, connected Relay, hosted models and performance budgets |
| `npm run test:extended` | Stress, reproduction and additional release checks | Three shuffled race passes with real services, one minute of parser fuzzing, both Go benchmarks, shuffled Node and React tests, repeated browser journeys, hosted settings and connected Relay |

The root [scripts](../package.json) run sequentially on a single machine. Use `test:extended:go`, `test:extended:web` or `test:extended:browser` to repeat only one stress workload. The extended command supplements full validation. It samples history selection, Agent navigation, compact workspace layout, reactions, delegation and procurement twice, plus two passes of each connected suite. Keep the seeds printed by each runner. The stress command chooses one numeric Go shuffle seed for all packages. Replay it with `node scripts/test-services.mjs stress <seed>` and inspect `test-results/go-stress.jsonl` for individual results. A repeat is a separate required execution. A failure is never retried for a pass.

The fast Go job verifies modules, vets the integration build and runs `go -C apps/api test -json -count=1 -parallel=8 -tags=integration -race` with a coverage profile across `./...` through the service runner. This includes all ordinary tests and the fuzz corpus. It then runs the MVP and the full profile without Agent, Relay or People. The default host test checks the separate `noorgchart` denial. The focused service command selects `^Test(Postgres|SpiceDB)` in the models and authz packages, without race instrumentation. No live services are needed for `go -C apps/api test -count=1 -short ./...`.

The fast web job compiles and tests the domain, checks React behavior, runs lint, validates generated files and types, and builds the static site with local environment settings disabled. Full validation reuses that output. `test:design:built` compiles the separate preview after those shared checks. For standalone catalog work, `test:design` also runs the checks. Keep the normal `npm run build` command for production build verification.

## Choose a test

| Need | Command | What it exercises |
| --- | --- | --- |
| Core behavior | `npm test` | Compile the domain to `.test-build/` and run Node workflows without a DOM |
| React and HTTP | `npm run test:react` | Vitest, jsdom, RTL, user events, actual client code and intercepted requests |
| Generated files and static checks | `npm run check` | ESLint, design tokens, schema, design checks and TypeScript |
| Service-free Go | `npm run test:server` | Module verification, vet, uncached package tests and statement coverage |
| One Go case | `go -C apps/api test -count=1 -run '^TestFailClosed$' ./internal/authz` | Deterministic gateway failure handling |
| Real service contracts | `npm run test:integration` | Zed and all PostgreSQL and SpiceDB tests in one private environment |
| Release profiles | `npm run test:profiles` | Node/Vite selection tests and three compiled variants at 390 and 1440 pixels in Chromium |
| Go feature selection | `npm run test:profile -- --profile=mvp` | Same feature map as the web bundle, translated to Go build tags |
| Public site and workspace | `npm run build` then `npm run test:browser` | Production assets under `/codename/` on loopback port 4296 |
| Design catalog | `npm run test:design` | Separate design build, generated view validation and focus on port 4194 |
| Local Relay | `npm run test:integrations` | Compiled Go demo, isolated sessions, durable bbolt data, live updates and file handling |
| Hosted models | `npm run test:models` | Separate hosted client build on port 4298, controlled same-origin responses and restricted state |
| Asset budgets | `npm run perf` | Static build on port 4315. Run after the regular build. Measures fresh contexts at two widths |

The singular `test:integration` runs real service tests. The existing plural `test:integrations` runs connected Relay browsers. Focused commands can omit other checks. Use a complete tier for a merge candidate.

## Real services

[`scripts/test-services.mjs`](../scripts/test-services.mjs) owns the processes for a single invocation across Go packages. Plain Go tests never start a service. The `integration` build tag includes the real fixtures. Tagged tests fail if their environment is missing. The `-short` flag does not select these fixtures.

1. The runner filters inherited database, SpiceDB, Zed and Go flag settings. [The installer](../scripts/test-tools.mjs) hashes downloaded or cached archives before extracting executables into a private temporary directory. To repair a corrupt cache, remove just the named archive under `test-results/tools/`. For an upgrade, review the official release assets and update versions and SHA-256 values together.
2. Zed validates [the schema](../infra/spicedb/schema.zed) and the positive and negative [synthetic expressions](../infra/spicedb/demo.yaml). A fresh loopback SpiceDB uses the same bootstrap, an in-memory store and a random key. Check readiness through the HTTP gateway. The [manual read-only lab](../infra/spicedb/README.md) is separate.
3. While SpiceDB starts, initialize one PostgreSQL cluster. POSIX uses a private socket directory with TCP disabled. Windows uses loopback and generated SCRAM passwords. Wait for `pg_ctl`, create `codename_test`, apply [the application migration](../apps/api/internal/models/schema.sql) once and grant DML to a separate login. Before seeding, verify the identity, database, ownership, row security and forced policies on all six tables.
4. Give each test a distinct workspace and a pool capped at four connections. Five concurrent database tests fit within 32 connections. Real handlers use independent transactions. Inspect successful writes from fresh reads, force rollbacks and commit failures, and check that rejection changes neither the source nor a foreign workspace. Never wrap the entire test in an outer transaction that would hide commit behavior.
5. Use the actual scoped adapter for real access decisions. The confirmed member must have a matching directory grant and the required active relationship. Model management and usage also require permanent administrator status. People rechecks access after reading rows. The [grant matrix](../apps/api/internal/authz/spicedb_integration_test.go) grants a single relationship to an otherwise eligible administrator and checks all 14 business operations. Each mutable test gets a distinct tenant in memory. The application has no policy writer or general role hierarchy. The [adapter tests](../apps/api/internal/authz/spicedb_test.go) exercise request encoding, consistency, cancellation, malformed replies and outages.
6. The runner stops both services and removes private storage on completion, failure or handled interruption. It keeps only pinned archives and requested test reports. Never export service tokens, supply production DSNs, or target a shared database for cleanup.

See the [server boundary contract](agent-architecture.md). Tests must keep workspace, actor, session and grants together. Use a scoped authorizer and verify rejection as well as acceptance. Denied actions must leave no protected rows, messages, usage, files or delivery events behind, as applicable. Keep real providers and publication disabled.

## Fixtures and naming

- Put Go cases in the owning package's `*_test.go`. Keep parsers, calculations, state machines, serialization and failure injection service-free. Add a corpus seed for each new parser boundary. Real database cases use `TestPostgres…` and real policy cases use `TestSpiceDB…` with `//go:build integration` and the appropriate feature tags. Update the expected cases and package selection in the service runner when adding a package or changing a name. Use `t.Parallel()` only with private state.
- Put pure TypeScript behavior in [the Node workflows](../tests/workflow.test.mjs) against the compiled domain. Use [the profile suite](../tests/profiles.test.mjs) for inclusion, omission and history upgrades. Explicitly register any new Node test file in its command.
- Add React cases under `tests/frontend/*.test.tsx`. Prefer accessible name, role, focus, visible status and keyboard interaction. Exercise the real component and client. Register exact MSW handlers before user input. Use [pendingRequest](../tests/frontend/server.ts) to inspect the pending state before responding. The [setup](../tests/frontend/setup.ts) unmounts, releases pending responses, drains fetch calls, resets handlers and storage, and fails on unhandled traffic even if the UI catches the rejection. Use fresh objects or structured clones for mutable responses.
- The [shared fixture](../tests/fixtures/model-responses.json) is consumed by the hosted client tests. [TestPostgresHTTPContract](../apps/api/internal/models/postgres_contract_test.go) compares it with actual settings POST, settings GET and availability GET through the Go mux. Verify the real UTC billing month before normalizing that one field. Review missing fields, empty arrays, nulls, privileges and key redaction in both languages when changing the wire shape.
- Normal browser specs use `tests/*.spec.ts`. Keep design examples in `*.preview.ts`, the connected demo in `relay.live.ts` and the hosted client in `models.hosted.ts`. Add a stable, descriptive title. Record the invariant, risk, positive and negative checks and any replacement in the ledger. Verify the replacement before removing an assertion.

## What needs a browser

The ledger assigns each Playwright case to a journey. The title identifies the variant and the checks describe the failure it should catch. Keep exhaustive permission and payload combinations close to the validating code. Use a browser when the observable outcome depends on one of these interactions.

| Journey | Reason for browser coverage |
| --- | --- |
| Public entry and forms | Native constraint validation, history and bookmarks, modal focus, device theme and the transition into a demo session |
| Identity and grants | Profile switching, route guards, settings and cross-tab expiration, revocation and removal with real storage events |
| Procurement and finance | Request through receipt in independent tabs, pending funding, pointer and touch interactions, detail and chart reflow |
| People and org chart | Accessible keyboard placement, drag, zoom, pan, view restrictions and access changes in an open tab |
| Agent, skills and models | Contenteditable selection, IME, paste, drop, uploads, inline skills, dialog focus, hosted recovery and secret exclusion from browser storage |
| Relay and notifications | Multi-session cookies, live delivery, acknowledgements, durable reload, attachments, notification stacking and scroll anchoring |
| Navigation and motion | Hash history, platform shortcuts, partial animation frames, rapid reversal, resizing, touch gestures and keyboard viewport changes |
| Design and accessibility | Real text metrics, contrast, responsive layouts, focus rings, native picker behavior and automated accessibility scans |
| Composition and release | Registered proposal rendering, rejection without operations, shared report totals, generated controls and omitted-feature bundles |

The main suite uses fresh browser contexts and explicit synthetic seeds. Keep the real demo sign-in cases. A profile in session storage only selects a fictional user. Connected Relay uses a real login per client because the cookies and delivery boundary are part of the contract. [Its fixture](../tests/relayServer.ts) builds the host and client once, then gives each case its own process, dynamic loopback port and store. It waits for the login page, captures server failures and removes each store. Browser clients created with `browser.newPage()` have independent contexts. Close additional clients in `finally`.

[The test builder](../scripts/test-build.mjs) uses the application's Vite configuration with local environment files disabled, clears inherited public settings and explicitly selects only the needed hosted mode. Profile bundles run in memory. [The demo request guard](../tests/demoNetwork.ts) restricts public forms and hosted models to local static assets and explicit page handlers. Treat every intercepted payload as synthetic. The model browser suite exercises the built client, while the Go HTTP tests exercise the actual database. There is no production model endpoint in the static demo.

When a journey spans tabs, assert any expected change in the background tab before switching to it. Use `page.bringToFront()` when the user switches tabs to interact. This keeps real background delivery checks and avoids slow input on inactive pages in Linux Chrome.

Use locators, a specific response registered before the action or an assertion on rendered state. For example, wait for `aria-current` before checking an exit animation. Measure related rectangles in one page evaluation. [Watch the actual animation](../tests/motion.ts) on layout changes and on animation frames. A short effect can finish before WebKit delivers a frame. Use `waitForDisclosure` before typing into a newly expanded form. When measuring an animation with random trajectories, keep the random sequence local to that page and drive elapsed time with the page clock. When a temporary notification is part of a cross-tab journey, keep the action within its display window and resume time after using it. Keep the performance observer's 550 ms post-ready measurement window separate from readiness. Avoid fixed synchronization sleeps, global network-idle waits and retry-based stabilization.

## Debugging and evidence

```sh
npm run test:react -- -t "closing the contact"
npm run test:browser -- --list
npm run test:browser -- --project=firefox -g "chat history groups" --workers=1 --retries=0
npm run test:browser -- --project=chrome --shard=1/2 --workers=2
npm run test:browser -- --project=chrome --shard=2/2 --workers=2
npm run test:integrations -- --project=webkit --repeat-each=2 --shuffle=1297 --retries=0
go -C apps/api test -count=3 -shuffle=8731 -short ./...
node scripts/test-services.mjs stress 40357
```

Build the static site before the main browser commands. Use `--project=chrome`, `firefox`, `webkit` or, on Windows, `edge`. The local `DEMO_BROWSER_CHANNEL` override is for a managed Chromium installation during a focused run. CI rejects it. Chrome and Edge add `@cdp` and `@chromium-layout` cases. Firefox has its own two-worker cap. Avoid competing previews on the same port.

Use `--add-reporter=json` and set `PLAYWRIGHT_JSON_OUTPUT_NAME` to a unique file for machine-readable Playwright results alongside the skip guard. Check project, file and full title together when comparing shards. Use `--trace=retain-on-failure` for local diagnosis with disposable data and `npx playwright show-trace <trace.zip>` to inspect it. Screenshots, server attachments and traces may include synthetic request details. Inspect them before sharing. Keep failure reports outside version control.

The fast Go command writes `test-results/go.jsonl` with test and package results and `test-results/go.cover` with race-enabled statement coverage. From the repository root, run `go -C apps/api tool cover -func=../../test-results/go.cover` or `go -C apps/api tool cover -html=../../test-results/go.cover -o ../../test-results/go.html`. Compare like build tags, test selections and instrumentation. The profile of a service-free run excludes the integration cases.

For Node coverage, first run `npm test` to compile the core. Then run `node --test --experimental-test-coverage --test-forbid-only tests/workflow.test.mjs`. This measures the JavaScript loaded by the workflow tests. It excludes the distinct React and browser suites. To write LCOV alongside the summary, create `test-results/` and pass `--test-reporter=spec --test-reporter=lcov --test-reporter-destination=stdout --test-reporter-destination=test-results/workflow.lcov` before the filename.

When debugging, check that the expected names ran. Go filters can match nothing and return success. The service runner checks named cases and fails on skips. The Node and React runners require executed tests. Normal browser runs reject empty or skipped selections and focused declarations. Record failures and their causes before repeating a run, keep retries off and replay the failing seed before trying other orders.

## GitHub Actions

[Verify workspace](../.github/workflows/verify.yml) handles pull requests and [merge groups](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#merge_group) without path filters. The candidate SHA is shared across required jobs. The workflow grants read-only repository contents access, disables persisted checkout credentials and supersedes older runs only on the same PR. The scheduled Monday run and manual dispatch also run extended validation and the existing toolchain freshness check.

1. **Fast Go and services** and **Fast web and profiles** can run concurrently. The Go job needs Node for the harness and no npm install. Native PostgreSQL 16 is present in the [Ubuntu 24.04 image](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md). The harness starts its own cluster. Web needs only the Chromium headless shell for the profile smoke tests.
2. The web job publishes the clean `dist/` as a [same-run artifact](https://github.com/actions/upload-artifact), including its hidden site marker. The main matrix and Linux performance check [download that artifact](https://github.com/actions/download-artifact) into their checkout. Failed jobs may reuse the successful build from that workflow run. No build is restored from another commit.
3. The ten main browser jobs use two workers each. Firefox and WebKit each run two halves. Chrome and the installed [Windows Edge channel](https://github.com/actions/runner-images/blob/main/images/windows/Windows2025-Readme.md) each run two halves with `--grep-invert '@cdp|@chromium-layout'` and one unsharded `--grep '@cdp|@chromium-layout'` job. The two client jobs cover all Linux projects and Windows Edge for design, hosted models and connected Relay. Linux also checks the performance budgets.
4. The final **modules** job runs even after an upstream failure and requires success from both fast jobs and both complete matrices. A failed, missing, skipped or cancelled prerequisite cannot satisfy its script. The scheduled-only checks have independent results. Repository protection still has to require the aggregate.
5. Use locked `npm ci` and cache npm downloads, Go modules and build outputs. Test results are uncached. Cache Authzed archives by OS, architecture and installer hash, and recheck the digest on extraction. Install only the assigned browser binaries for each job. Job-specific failure artifacts retain Go reports or Playwright output for seven days. On failure the extended job also keeps the Go stress results and any failing fuzz input. Inspect synthetic data and remove private details before forwarding a trace.

To check a matrix change, run `npx playwright test --list` with and without each project and filter combination. Compare project, source file and full title as a multiset. The union must equal the unfiltered selection exactly once per project. Include both Chromium-specific filters and verify Edge on Windows. Prefer `--add-reporter` for extra Playwright evidence. Replacing the configured reporter, using `--pass-with-no-tests` or narrowing a required command can invalidate the selection guarantees.

## Activate protection after rollout

**Local changes do not enforce merges.** At the December 2026 audit, `main` had no branch protection, active ruleset or merge queue. The existing GitHub Actions job already emits a check called `modules` for a smaller suite. Requiring that check before the workflow lands could block other contributors and direct pushes while still accepting the older coverage. No GitHub setting was changed.

1. Land the expanded verification workflow through the normal review process. On a fresh pull request based on the updated `main`, open **Verify workspace** and verify the commit SHA, full job graph, every expected shard and the final `modules` check from GitHub Actions. Refresh older open PRs so a successful result from the old workflow cannot qualify them.
2. Before activating protection, verify the blocking path on a disposable PR. Fail a mandatory check intentionally and confirm `modules` fails when a dependency fails or gets skipped. Supersede an old PR run and confirm the new SHA receives its own complete result. Remove the test change, then record a successful full run. GitHub requires [a recent successful check](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) within seven days for selection.
3. Coordinate the impact on direct pushes, administrators and existing PRs with maintainers. Once ready, an administrator can create a [protection rule for `main`](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches). Require pull requests and status checks, select the unique `modules` check with GitHub Actions as its source and require branches to be up to date before merging. Review who can bypass the rule. Keep the scheduled-only jobs out of the required list.
4. Confirm a fresh PR is blocked while any required check is pending or red, and becomes eligible after all mandatory jobs on the current candidate succeed. Check from an account subject to the rule. If the check is missing, inspect the event, job name, source app and SHA before proceeding.
5. If a [merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) is adopted later, verify a distinct `merge_group` run on the queue's SHA and confirm that a PR update cannot cancel it. Keep the same aggregate check.

Until steps 1–4 are confirmed on GitHub, treat remote enforcement and hosted wall time as unverified.
