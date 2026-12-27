# Test suite audit and verification

**Local verification through 2026-12-27 UTC, starting from `ac63f5b4`.** See the [testing guide](testing.md), [behavior ledger](test-coverage.csv) and [command record](test-runs.csv). The ledger tracks the behavior, positive and negative checks, risk, disposition, original and current source, evidence, status and per-case timing where available.

[Performance](#before-and-after-performance) · [Counts](#test-count-breakdown) · [Coverage](#critical-coverage-matrix) · [CI estimates](#linux-rehearsal-and-a-runner-minute-estimate) · [Commands](#what-ran) · [Failures](#reliability-findings-and-corrections) · [Regression checks](#can-the-tests-catch-regressions) · [Remaining work](#completion-and-remaining-work) · [Changed files](#changed-files)

## Executive summary

- **Regression protection.** All 761 original entries were retained. There are 58 additions, giving 816 executable cases and three static validators. Real PostgreSQL, SpiceDB, native policy assertions and the race detector now run in the fast gate. Go statement coverage moved from 80.5% to 81.3% on identical production code. The final suite caught all 23 deliberate defects, including two gaps exposed during the audit.
- **Speed.** On the Mac, the expanded cold gate including setup took 2m 32s, within the four-minute objective. The warm median was 1m 27s, within that objective. The 60 common Go cases took 31.0% less time. The full command took 25m 23s on one Mac, mostly in the browser suite. A Linux scheduling estimate with separate npm installs and browser downloads gives 8m 55s, within the ten-minute target before hosted overhead. The estimate assumes twelve concurrent downstream runners and about 60.7 unweighted runner minutes.
- **Reliability.** Fast, full and extended commands ran locally. The 1,573 Mac and 1,573 Linux browser results each matched the expected suite without skips or retries. An additional 555 executions used the actual Linux Edge channel. The original Mac verify command stopped with four browser failures. Earlier trials also exposed permission-fixture and selection problems. The failures and evidence for their corrections remain below.
- **Rollout still open.** Windows execution, hosted duration, hosted cache behavior and actual merge blocking are unverified. GitHub still has the smaller workflow and no required check on `main`. The workflow change is local. Follow [the activation procedure](testing.md#activate-protection-after-rollout) once it has landed.

### Scope and design decisions

1. The read-only audit captured the original dependency graph, package boundaries, build tags, handlers, database migration, transaction and policy interfaces, client entry points, browser projects and historical checks. The [coverage matrix](#critical-coverage-matrix) maps the supported behaviors and gaps.
2. Backend, frontend and browser work proceeded in parallel with separate file ownership. A common response fixture connects the Go handlers to React. The root scripts own service lifecycle and build modes. The service, application and policy tests retain independent allow and deny paths. The changes leave production Go and web sources, database migration, permission schema and deployment untouched. The lockfile adds 97 development-only entries without changing prior dependency versions or integrity values.
3. Browser scheduling and command selection followed the shard measurements. The original Node and browser cases remain where real storage, layout, keyboard, touch, scrolling or cross-tab delivery add distinct evidence. The nine browser journey groups cover public entry, identity and grants, procurement and finance, People, Agent and models, Relay, navigation and motion, design and accessibility, and composition and release. The former 500 ms touch wait is now controlled, with checks immediately before and at the 420 ms threshold. There are no fixed Playwright synchronization sleeps or blanket network-idle waits.
4. An independent review reconciled the inventory, challenged the grant matrix and found the saved Go filter problem. Both gaps received failing controls and corrective checks. The [verification details](#what-ran) distinguish final commands, probes, historical data and still-unverified behavior.

## Before and after performance

Unless identified as hosted or Linux, these are Mac wall times. The full commands and PR gates cover different work. Percentages are restricted to comparisons using the same test selection, worker count and machine. A single sample can vary with load.

| Metric | Before | After | Improvement or scope |
| --- | ---: | ---: | --- |
| Cold PR gate with setup | 133.261 s | 151.760 s | Expanded coverage, one cold sample each |
| Warm PR gate with setup | 84.320 s | 87.404 s | Expanded coverage, medians of two |
| Warm fast command alone | No equivalent | 80.542 s | Includes both real services and race coverage |
| Full validation runtime | Incomplete. Original verify failed at 21m 52s | 25m 23s | One serial command on one host per revision |
| Go unit runtime, 60 common tests | 18.933 s | 13.062 s | 31.0% less time |
| Go integration runtime, two common tests | 1.302 s | 1.326 s | 1.8% more time, ready services |
| All real integrations, new runner | No equivalent | 5.646 s | Eight plus Zed, startup and cleanup |
| Go race and coverage, ready services | 22.508 s | 16.730 s | 62 vs 71 top-level tests |
| Vitest runtime | Absent | 4.123 s | Nine new React cases, two workers |
| Node compile and workflow, three-run median | 3.068 s | 3.058 s | 0.3% less time |
| Playwright runtime, main only | 1,290.147 s | 1,274.443 s | 1.2% less time |
| Design catalog, standalone | 43.525 s | 41.457 s | Full gate shares lint and type checks |
| Relay browsers | 63.659 s | 47.026 s | 15 vs 18 executions and isolated hosts |
| Hosted model browsers | 23.085 s | 23.693 s | 12 executions, stricter network guard |
| Performance budgets | 77.264 s | 78.592 s | 24 targets, three samples each |
| Infrastructure startup | 6.234 s initdb alone | 1.600 s both services | Different stages, see below |
| Dependency installation, cold setup | 14.447 s | 16.017 s | Locked npm and Go inputs, new dev dependencies |
| Total CI runner minutes | 1.88 median per successful historical job | Hosted measurement unavailable | Linux estimate below. Protection inactive |

The nine original component commands all passed when run separately in the audit. Their measured times sum to 1,594.767 s (26m 35s), including differences in cache warmth and some overlapping work. This sum is a reference for scope. The subsequent unmodified `npm run verify` stopped in its main browser step with exit 1. See [the failures](#reliability-findings-and-corrections). There is no successful original end-to-end wall time for a percentage comparison.

For the matched Go medians, the three measured runs after a warmup were 19.069, 18.933, 18.449 vs 13.062, 13.456, 13.008 s for ordinary tests and 1.355, 1.272, 1.302 vs 1.343, 1.326, 1.299 s for the two original service tests. The common tests retain the original names and behavior, with stronger assertions in several cases. The two-service measurement includes Go build checks and test execution in one shared private lab. The small difference is within the observed run-to-run variation. The new suite with all eight service tests took 1.317 s there. The same 60 parent and 78 child names passed in each ordinary run. The two integration cases also matched across revisions. The complete tier includes every addition.

Most of the service-free reduction came from Relay, whose median package time fell from 18.033 s to 12.286 s. Its independent tests now overlap while retaining durable writes. The host package increased from 4.696 s to 8.279 s, including the nested build without the org chart. Both revisions ran with `GOFLAGS=-count=1` in the matched trials. The revised host test additionally requires proof that the named denial case ran. These package times overlap. They measure the trade-off at the chosen concurrency and cannot be added as a serial total.

### Compilation, services and fixture costs

| Mac measurement | Before | After |
| --- | ---: | ---: |
| Uncached Go run with empty build cache | 38.440 s | 28.679 s |
| Same command with warm builds, two-run median | 18.710 s | 13.908 s |
| First short race run in those caches | 39.524 s | 34.320 s |
| Warm short race run | 25.786 s | 15.948 s |
| Core TypeScript compile | 2.290 s | 2.473 s |
| Compiled Node suite only | 0.447 s | 0.391 s |
| Production build with checks | 24.114 s | 22.375 s |
| Compiled profiles and bundle smokes | 15.593 s | 13.252 s |
| npm and Go setup, cold / warm / warm | 14.447 s / 5.204 s / 4.555 s | 16.017 s / 5.729 s / 5.143 s |
| Seed a synthetic workspace | 4.842 ms | 2.474 ms |
| Vite preview to first valid HTML | 241.56 ms | 246.44 ms |
| Relay startup to login form | 506.07 ms | 359.69 ms |
| Login, HTTP-only cookie and session read | 3.72 ms | 4.19 ms |
| Relay client build | 2.546 s | 2.769 s |
| Relay server compile | Included in go run | 0.581 s once |

The original default Go run passed 60 tests and skipped the two optional real cases. Its service-free successor passed 63 and has no service code in its selection. Some early cold and warm samples overlapped discovery or other baseline work. The original PR timing also allowed cached results in a nested Go command. Use the matched runs above for comparisons. The independently timed warm short race run took 16.611 s.

In the initial lab, PostgreSQL initialization, server readiness, migration and SpiceDB readiness took 6.234 s, 0.139 s, 0.063 s and 1.830 s separately. In the three new PR runs, PostgreSQL initialization and start took a median 1.006 s. Database creation, migration and grants took 0.130 s. SpiceDB started concurrently. Tool verification and native schema validation took 4.112 s cold and 1.825 s warm. The setup figure above excludes tool downloads. Seeding used a timer in a temporary Go overlay around ten workspace creations per version. Server readiness and login are five-sample medians. Each launch used an unused port and fresh storage. Individual launches of the compiled Relay host take less setup, with one host per test to avoid state sharing.

| PostgreSQL test parallelism | Package seconds for six passes | Largest observed count of test connections |
| ---: | ---: | ---: |
| 1 | 1.359 | 4 |
| 2 | 1.040 | 5 |
| 4 | 0.931 | 7 |
| 8 | 0.914 | 5 |

All five PostgreSQL cases ran six times at each setting with seed 8731. Connection samples came from an independent session about every 30 ms and can miss peaks. Five four-connection pools fit within the private cluster's 32-connection limit. Two simultaneous service commands with intentionally invalid inherited settings each passed eight Go tests and 52 native assertions in a combined 10.666 s. Their private directories had mode 0700 and were removed on exit.

The original benchmark bodies still measure real commits and composition previews. Values below are medians of three samples in nanoseconds, bytes and allocations per operation. Storage and machine load affect these results.

| Benchmark | Before, ns / B / allocs | After, ns / B / allocs |
| --- | ---: | ---: |
| Commit | 40,739,273 / 24,301 / 138 | 41,947,805 / 23,889 / 138 |
| Preview | 111,249 / 69,691 / 1,137 | 112,094 / 69,697 / 1,137 |

## Test count breakdown

The [ledger](test-coverage.csv) counts a named Go test or fuzz target once. The separately compiled no-org-chart denial is distinct. Named subtests and six fuzz seeds are tracked under their parent. The default full Go run grew from 62 to 71 top-level tests and from 78 to 103 child cases. Service-free tests include local bbolt and in-process HTTP. The integration row counts tests that need PostgreSQL or SpiceDB.

For Playwright the unit is a file plus its full expanded title. A different profile, theme or layout in the title is distinct. The same test on a second engine, a shuffle, a repeat, overlapping tiers and Go build-tag reruns add no unique cases. Each named schema assertion, Node test, compiled profile and route/width budget counts once. Three samples of a performance budget are one check.

| Category | Before | After | Difference |
| --- | ---: | ---: | ---: |
| Go unit and service-free | 61 | 64 | +3 |
| Go integration | 2 | 8 | +6 |
| Authorization/schema, native expressions | 13 | 52 | +39 |
| Node workflow | 92 | 92 | 0 |
| Node/Vite profiles | 7 | 7 | 0 |
| Chromium bundle variants | 3 | 3 | 0 |
| Vitest unit | 0 | 0 | 0 |
| React integration with Vitest | 0 | 9 | +9 |
| Playwright E2E | 554 | 555 | +1 |
| Page performance budgets | 24 | 24 | 0 |
| Extended tests, unique benchmarks | 2 | 2 | 0 |
| **Total unique executable cases** | **758** | **816** | **+58** |
| Additional static validators | 3 | 3 | 0 |
| **All ledger entries** | **761** | **819** | **+58** |

The schema breakdown is 18 allow and 34 deny expectations on 44 synthetic relationships. Original browser executions on the Mac were 1,524 main, 19 design, 15 Relay and 12 hosted. Relay now has 18 executions. The total grew from 1,570 to 1,573. The extra journey checks the missing cookie, loss of an established session and absence of any rejected write after another login.

## Test dispositions

| Disposition | Count | Rationale |
| --- | ---: | --- |
| Kept | 616 | Existing observable contracts, negative paths and historical failures remain useful at their original layer |
| Refactored | 145 | 36 Go cases, a benchmark, 81 expanded browser cases, three profile builds and 24 budget checks gained safer fixtures, stronger checks, parallel isolation or deterministic synchronization |
| Replaced | 0 | No cheaper test was shown to subsume an original contract |
| Merged | 0 | Shared setup and repeated compilation could be removed without merging behaviors |
| Deleted | 0 | No test met the no-unique-value criterion |
| Newly added | 58 | Nine Go cases, 39 native policy assertions, nine React integrations and one connected Relay journey |


### Reading the ledger

Use the stable ID to follow a behavior across revisions. The `baseline` column points into the original commit and `current` points into the reviewed files. Expanded cases can share the same declaration. The `checks` column summarizes observable requirements. The `replacement` column explains a refactor or addition and is empty for unchanged cases. The time columns use milliseconds, with browser timings split by engine.

Risk guides review priority. High covers sensitive domains and cases such as denied access, private data, financial state, persistence, recovery and critical workflows. Medium covers other behavior, including many interactions and layout checks. Both priorities are required within the indicated tier. Use the evidence column to locate the suite and the [command record](test-runs.csv) for actual run results.

## Critical coverage matrix

The evidence column uses stable IDs from the [ledger](test-coverage.csv). It identifies representative checks at the point where a regression becomes observable. A permissions matrix alone cannot show whether a rejected change was committed or published.

| Domain | Before | After | Verification evidence |
| --- | --- | --- | --- |
| Authentication | Demo user selection, trusted origins, cookie and binding checks, stale access snapshots | Exercise expiry, rotate login during an upload and clear a real browser session. Require empty rejection responses, no signal to the peer and no rejected history on disk | GO-025, 029, 051, 060–063, 071 and PW-546, 555 |
| Authorization | Scoped directory and failure checks, optional real policy reads, 13 native assertions | Exercise the real app adapter, 52 native assertions, inactive or ungranted members, grant and revoke during People reads, separate management and usage rights and all 196 combinations of single grants and requested actions | GO-009–015, 035, 066, 069, 072, ZED-001–052 and REACT-007 |
| Tenant isolation | Workspace bindings, concurrent composition, group and delivery boundaries, optional member visibility query | Use the same login ID across workspaces with a current revision. Reject the foreign origin and direct cross-tenant SQL. Read both workspaces again | GO-022, 023, 028, 035, 044, 062, 066, 068, 069 |
| Persistence and constraints | Real bbolt restart and replay, optional PostgreSQL settings and usage | Apply the actual migration, check non-owner forced row security on all six tables and distinguish unique, referential, null, check and policy failures | GO-035, 049, 055–058, 067, 068, 071 |
| Transactions | Concurrent send ordering and spend reservations, ambiguous provider settlement | Race four writers at one revision. Verify one winner, three conflicts and committed state. Check ledger rollback, deferred constraint failure, outage and recovery from a new pool | GO-035, 056, 067, 068, 070 |
| API contracts | Origin, input type, body sizes, path and method handling, provider decoding, streaming and delivery | Compare actual settings and menu JSON with the React fixture. Check empty failure bodies, byte limits, malformed requests, release on rejection and withheld results after revocation | GO-001, 030–035, 050, 051, 064–068, 070, 071 |
| Business logic | Procurement lifecycle, self-approval denial, grant ceilings, finance limits, notifications and competing decisions | Keep domain coverage and verify more money and access invariants across real commits. Add a parser fuzz target with valid and invalid seeds | NODE-056, 061–067, 070–083, 089–090 and GO-035, 065, 068 |
| Frontend behavior | Domain state, profile bundles and built-browser journeys in both themes | Add keyboard resubmission, cancellation, stale actor, malformed read, redirect safety, permission loss, conflict and failed edit recovery with real React subscriptions and intercepted HTTP | REACT-001–009, BUNDLE-001–003, PW-551–554 |
| E2E workflows | Static site, demo role journeys, catalog, controlled hosted settings and loopback Relay | Preserve every project and title. Isolate mutable Relay processes and stores. Test missing session before login and after clearing access. Block unexpected requests even on handled errors | PW-001–555, including 510, 523, 546–555 |
| Historical regressions | Retired grants, legacy IDs and shortcuts, corrupted storage, ambiguous sends, IME and navigation | Keep the migration and recovery checks. Assert the touch threshold on a controlled clock, sample both inset edges together and wait for the current route before checking exit frames | NODE-012, 036, 090, 092, GO-041, 053, PW-037, 082, 196, 331, 336, 547 |

### Boundaries and gaps

- The sign-in screen selects a synthetic user. The connected demo issues a session and the server accepts an externally verified binding. There is no password verifier or account recovery service in this repository. Test unauthenticated access, invalid credentials at the available boundaries, expiry, cancellation and revocation. Do not infer real identity-provider coverage.
- The production SpiceDB adapter is a read-only additional check. Permissions intersect the active member with explicit grants, plus permanent administration where applicable. Exercise delegation in the application and test relationship changes only through the disposable fixture. There is no generic role hierarchy or production relationship writer to simulate.
- The exercised HTTP cases include 400, 401, 403, 404, 405, 409, 413, 415, 429 and 503. Database and provider outages in these routes use 503. Tests do not invent a generic 500 contract, a customer model endpoint or a new pagination protocol. Synthetic provider responses, controlled transport loss and browser APIs remain deliberate test doubles.
- The real database checks cover fresh schema installation and the current constraints, transactions and policies. Existing stored records and revisions have application migration tests. The project has no PostgreSQL upgrade sequence or historical production dump to validate. The full-metering scenario uses the database's real UTC billing month. The shared JSON comparison validates the observed month before normalizing that single field.
- The test change leaves application sources, SQL and SpiceDB permissions untouched. The defects found in verification concerned test synchronization, fixtures and selection. Local test results cannot establish live provider, release, assistive-technology, device or production-data compatibility.

## What the numbers mean

The starting point was clean commit `ac63f5b4`. A separate archive preserved the old commands and sources. The main local machine was an x64 Mac on Darwin 25.6 with four physical cores, eight logical CPUs and 32 GiB of RAM. It used Node 26.15.1, npm 11.19.0, Go 1.27.5, PostgreSQL 14.24, SpiceDB 1.58.0, Zed 1.2.1 and Playwright 1.65.2. The Mac's Docker daemon was unavailable. Service and browser container comparisons used a disposable Ubuntu 24.04.5 x64 guest with four virtual CPUs, 8 GiB of RAM and no host mounts. It used Node 26.15.1, npm 11.21.3, Go 1.27.5, PostgreSQL 16.16 and the same pinned Authzed and Playwright versions. All test data was synthetic.

The guest exercises Linux binaries and shell commands. Its network, processor, disk and memory differ from [hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). In particular a standard public Ubuntu runner has four virtual CPUs and 16 GB of memory. Linux shards ran sequentially inside this one guest. The job graph in [the workflow](../.github/workflows/verify.yml) allows them to run concurrently after the web job.

The [command log](test-runs.csv) records selected actual CLI invocations, UTC start times, elapsed seconds, child CPU seconds, largest reported individual resident set and measured outcomes. CPU time can exceed wall time. Summing concurrent test durations estimates workload. It does not give completion time. Per-process RSS misses simultaneous browser processes. A process-tree snapshot double-counts shared pages. Samples taken during concurrent investigation are useful for reproducing failures and are excluded from speedup claims.

- The cold PR comparison used empty, distinct npm download, Go module, Go build and browser cache directories. The new tool archive cache also started empty. It includes setup and browser downloads on a Mac with OS libraries and PostgreSQL already installed. Warm repeats reuse those downloads and compiled packages, reinstall npm dependencies from the lockfile and re-execute the tests. There was no operating system cache flush.
- The old PR sequence ran setup, workflow tests, server checks, build, Chromium installation, profile bundles and two Go feature selections. The full historical local command was `npm run verify`. Old routine runs could skip two real service cases. Both were also run separately against a private migrated cluster and the read-only SpiceDB bootstrap. The expanded gate uses its own service runner and includes the race detector.
- Package tests use `-count=1` or a deliberate repeat count. The old nested no-org-chart invocation could reuse test results. The new one checks the actual pass by name. The matched timing comparison excludes only the two former optional services and three new service-free top-level cases from **both** revisions. That filter is confined to the measurement. Required runs use the complete tagged selection.
- The original Playwright baseline used four local workers with Firefox limited to two. Shard measurements use two workers per process. Browser comparisons use project, file and full title, including parameter values. The expected set is obtained independently with `--list`. The no-retry check requires exactly one passing result per selected key. Comparing raw Playwright IDs alone fails across some shard selections.

## Bottlenecks and trade-offs

1. The original main matrix took 1,290.147 seconds, with 4,869.43 aggregate case seconds across 1,524 project executions. One long browser file contains many independent scenarios, including geometry, input, accessibility and cross-tab behavior. Its cases can already run in parallel. Session reuse across these cases would compromise role, local storage and grant isolation. Keep clean contexts and seed only the needed state.
2. The earlier design command repeated a full type and lint pass after the main build. The production build alone took 24.114 seconds while a direct production Vite build took about three. Share the checked static output within a run and build distinct modes only where needed. Keep the standalone design command self-checking.
3. Durable Relay writes dominated ordinary Go runs. In exploratory runs at package parallelism 2, 4 and 8, the medians were 16.40, 14.68 and 11.12 seconds. At 12 and 14 the medians were 13.94 and 11.68 seconds. The samples overlap other work. Eight retained 128 concurrent writes in the ordering test, synchronization to disk, replay, restart checks and production storage semantics.
4. The earlier migration itself took 63 ms, much less than the measured 6.234 seconds for cluster initialization. One cluster per invocation, one migration, unique workspaces and bounded pools kept real commits visible. There was no evidence to justify database cloning or a container per package. The disposable Linux comparison below includes both native PostgreSQL and the official container.
5. A single Vitest worker took a median 7.197 seconds across three order seeds. Two took 4.518 seconds with the same nine tests. Only the two React files use jsdom. The 92 pure workflow checks stay on Node. The browser worker comparison used 24 executions per setting with the same order seed. One, two and four workers took 169.802, 97.101 and 74.096 seconds. The corresponding CPU totals were 271.95, 280.75 and 336.64 seconds. Two workers suit a standard runner. A sampled two-worker process tree on the Mac reached 3,127 MiB of summed resident memory during a successful half.
6. With lightweight failure tracing, 18 Relay executions took 74.873 s on one worker and 51.207 s on two. The faster setting used 125.22 CPU seconds versus 103.69. Hosted settings used 45.19 CPU seconds for one worker versus 57.58 for two in separate 12-case trials. The second worker saved about eleven seconds in that small sample. Use two workers for Relay and one for the shorter hosted suite. These exploratory timings can include competing work and setup changes. They informed the configuration, with no claim of a controlled speedup.

### Hosted baseline and downloads

Seven successful `modules` jobs in the ten PR runs sampled lasted 77, 97, 104, 113, 114, 120 and 257 seconds. The median was 113 seconds or 1.88 raw runner minutes. Across the seven, the sum was 14.70 runner minutes before billing rules. The median interval from creation to last workflow update was 122 seconds, including scheduling and reporting. Three unsuccessful runs were outside the success sample. The failed steps were [build after 72 seconds](https://github.com/mccarthykp/codename/actions/runs/51711058418), [setup after 11 seconds](https://github.com/mccarthykp/codename/actions/runs/51711054952) and [build after 68 seconds](https://github.com/mccarthykp/codename/actions/runs/51711018790). These are whole-job durations. The ten jobs consumed 17.22 raw minutes. The step names do not establish underlying causes. The individual commits, action versions and cache states differed. Median server, build, profile and Chromium setup steps took 28, 19, 11 and 24 seconds respectively. The Chromium step ranged from 15 to 161 seconds. The job and step durations exclude queue time.

The pinned Linux amd64 Playwright image manifest for `mcr.microsoft.com/playwright:v1.65.2-noble` totaled about 947 MiB of compressed layers. The matching Linux downloads totaled about 542 MiB including ffmpeg and the shell. Chrome for Testing, Firefox, WebKit and the standalone headless shell were approximately 199, 113, 101 and 126 MiB respectively. A native cold Mac installation of each full engine took 12.117, 15.281 and 18.047 seconds in that order, and the shell took 6.400 seconds. A warm all-engine install check took 1.780 seconds. These figures exclude hosted Linux system packages, runner image reuse and artifact transfer. An additional Linux trial measured the actual image pull. Hosted cache savings are unknown.

### Linux setup experiments

| PostgreSQL 16.16, two clients | Native | Container |
| --- | ---: | ---: |
| Ready to connect | 0.813 s | 1.595 s |
| Database, schema and grants, incremental | 0.117 s | 0.189 s |
| From launch through both client checks | 0.941 s | 1.988 s |
| One start including cleanup | 1.077 s | 2.102 s |
| Separate starts including cleanup | 2.162 s | 3.792 s |

Each row gives the median of three samples with the application migration, the non-bypass login, the same two smoke queries and a limit of 32 connections. The per-client starts were sequential. The native server used a private Unix socket. The `postgres:16-bookworm` container had no network or published ports and the clients used Docker exec. A cold image pull added 7.970 s. One Go package accesses PostgreSQL. The repeated starts model a possible design and carry no savings claim for the old CI job. There is no new dependency on Docker.

A bare guest needed 51.295 s for system packages covering every Playwright engine. With libraries present, the cold downloads took 13.680 s for Chromium, 9.919 s for Firefox, 8.747 s for WebKit and 8.422 s for the shell. Checking the installed versions took 0.872 s. A cold pull of the matching Noble image by digest took 73.225 s. Launching all four targets and reading accessible headings took 3.668 s natively and 4.634 s inside the network-isolated image. The image includes all engines. Native installation allows each main job to acquire only its assigned browser and use the [runner's installed packages](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md). Benchmark the actual hosted logs before deciding to cache binaries, pull the full image for each shard or change the runner size.

### Time spent switching tabs

Linux Chrome spent about two seconds on many individual clicks in an inactive tab. A small two-page counter with the same engines showed normal click and frame times. It did not establish a general browser cause. The affected application journeys reproduced the problem across both worker assignments. We compared 14 titles with the same built assets, two workers, no retries and per-action timings in both versions. The second seed reversed which version ran first.

| Shuffle seed | Original input order | Explicit tab switch | Clicks, hovers or taps taking at least 800 ms before / after |
| --- | ---: | ---: | ---: |
| 8731 | 203.686 s | 41.381 s | 112 / 0 |
| 1297 | 197.408 s | 45.569 s | 116 / 0 |

All 56 executions passed. The median fell from 200.55 s to 43.48 s (78.3% less wall time for this selection). Tests now bring the acting page forward before input. Checks for background delivery, revocation, notifications and storage changes still happen in their original order. No application behavior, input method, timeout or assertion changed in this comparison. This comparison covers only the two matched trials in the Linux VM.

### Browser scheduling

Each original shard had 762 cases. The two-worker executions took 1,043.551 s and 795.653 s. Summing the individual test durations gave 2,053.07 s and 1,566.18 s respectively. These were consecutive runs on one machine. The combined wall time was 1,839.204 s. On two identical independent runners the slower half alone would exceed the full target. The first shard had all Chrome cases and 224 Firefox cases. The second had 269 Firefox and all WebKit cases. The union matched all 1,524 original project/file/title keys once, with zero retries or skips.

The 45 Chrome-only input and geometry cases took 486.78 aggregate seconds out of 1,465.31 s for Chrome. Giving those cases their own job reduces the long tail. Ordinary two-way and three-way slices of all Chrome cases had projected longest test phases of 427.0 s and 371.9 s. With the two filters applied, the longest Chrome job projects to 288.7 s. The underlying tests and browser matrix are the same.

| Main selection | Actual cases selected per job | Modeled test seconds per job |
| --- | ---: | ---: |
| Chrome, shared halves | 247 / 246 | 288.7 / 200.6 |
| Chrome, native input and geometry | 45 | 243.4 |
| Firefox | 247 / 246 | 329.0 / 235.5 |
| WebKit | 247 / 246 | 303.7 / 208.7 |
| Edge, shared halves | 247 / 246 | Unmeasured on Windows |
| Edge, native input and geometry | 45 | Unmeasured on Windows |

The model joins Playwright's actual filtered `--list` selections to individual Mac results, then divides the aggregate by two workers. Treat the figures as scheduling estimates. They exclude worker imbalance, dependencies, setup, artifact uploads, downloads, queueing and hosted resource differences. No undocumented runner weight or timing file is needed. Listing Edge was checked by enabling the existing Windows project in a disposable copy for discovery only. It yielded 538 main, 7 design, 6 Relay and 4 hosted cases. The expected pre-merge total with Edge is 2,128 Playwright executions.

The clean production output contained 41 files and 3,404,209 bytes including `.nojekyll`. Individual file compression at levels 1 and 6 totaled 2,709,692 and 2,654,468 bytes respectively, excluding container metadata. Sharing this output prevents a different build reaching each main browser. The design, model and Relay clients have different build inputs, so each receives its own build.

### Linux rehearsal and a runner-minute estimate

A fresh source copy ran the Go and web steps without test-result caching. A second copy installed its own npm tree and received the checked output. All 374 source files agreed between staging manifests and all 41 distributed files agreed by SHA-256. Raw times include the extra JSON reporter. Microsoft Edge 159.0.4402.72 ran on Linux using the local channel override with two workers and no retries. This checks the fourth browser. The Windows operating system and hosted image are still outstanding.

| Workload | Browser executions | Measured seconds | Mean guest CPU | Peak sampled guest use, MiB |
| --- | ---: | ---: | ---: | ---: |
| Chrome, shared 1 | 247 | 295.9 | 241% | 2,028 |
| Chrome, shared 2 | 246 | 211.8 | 263% | 1,930 |
| Chrome, native input and layout | 45 | 294.3 | 222% | 1,811 |
| Firefox 1 | 247 | 403.0 | 277% | 2,303 |
| Firefox 2 | 246 | 286.7 | 293% | 2,512 |
| WebKit 1 | 247 | 441.1 | 299% | 2,165 |
| WebKit 2 | 246 | 310.5 | 309% | 2,177 |
| Edge on Linux, shared 1 | 247 | 313.3 | 243% | 1,927 |
| Edge on Linux, shared 2 | 246 | 226.7 | 265% | 1,824 |
| Edge on Linux, native input and layout | 45 | 310.2 | 233% | 1,866 |
| Clients and perf, Linux | 49 + budgets | 171.1 | 202% | 1,905 |
| Edge clients on Linux | 17 | 36.9 | 231% | 1,582 |

The CPU and memory columns sample the whole guest about every ten seconds and on command completion. Four busy logical CPUs would give 400%. Memory is total less available, including the OS. Samples can miss peaks. The client rows sum the separate commands. The Linux row includes 71.801 s for all 24 budgets.

- **Measured components.** With a warm Go toolchain, module download and the full fast Go job took 19.482 s combined. The web job took 66.067 s, including installation, checks, shell verification and profiles. These ran in sequence here. Their maximum is the ideal parallel fast path. Empty-cache Mac results are above. The Ubuntu library and browser caches were warm for this gate.
- **With downloads and dependencies already present.** The two fast jobs plus the measured browser and client commands sum to 56.45 raw runner minutes. The longest dependency path is 8m 27s. This omits npm installation in the twelve downstream jobs. Adding the measured 11.123 s clean install separately to each raises the projection to 58.68 minutes of compute and 8m 38s of wall time.
- **With additional browser downloads.** The estimate rises to 60.66 raw minutes and 8m 55s of wall time when each Linux shard downloads its browser, the Linux client job downloads all three and the web job downloads the shell. Edge is assumed present as on the [Windows image](https://github.com/actions/runner-images/blob/main/images/windows/Windows2025-Readme.md). The Edge measurements used the separately installed Linux channel.
- **Runner availability.** In that download scenario, four available runners give a best possible 16m 04s, eight give 10m 30s and twelve give 8m 55s. For each limit, the model finds the shortest feasible assignment of the twelve measured downstream durations to equal-speed runners, then adds web preparation. The Go job completes during that preparation. This assumes the best start order and no extra restrictions on Windows capacity. Actual job ordering can add time.
- **Unmeasured.** None of those projections includes checkout, action setup, cold Go caches, new system packages, artifact transfer, cache saving, job startup, the final status job, queueing, OS-specific billing weights or Windows performance. They assume enough parallel runners and the guest's execution speeds. A real hosted PR can miss the ten-minute goal, particularly if the longest shard (linux-release-reviewed-webkit-1) competes for workers. The workflow adds substantial mandatory coverage and aggregate compute over the old PR job. Collect the first hosted timings before changing shard counts or caches.

## What ran

The [run record](test-runs.csv) gives UTC start times, commands, exit codes, resource samples and counts. The focused commands below are separate invocations. A tier includes other commands, so their durations should not be added to its wall time. The clean Mac copy was created from source files alone. It used locked setup, separate download and build caches, and the locally installed browser builds for the full run. The [guide](testing.md) describes each command and prerequisite.

| Command | Wall time | Exit | Scope |
| --- | ---: | ---: | --- |
| `npm run verify` | 1,312.167 s | 1 | Original verify stopped in its main browser step |
| `npm run test:fast` | 129.216 s | 0 | Clean fast tier, initial locked install |
| `npm run test:fast` | 79.381 s | 0 | Fast tier, warm build caches |
| `npm run test:fast` | 81.703 s | 0 | Independent warm fast repetition |
| `npm run test:full` | 1,523.143 s | 0 | Full tier in the clean working copy |
| `npm run test:extended` | 493.397 s | 0 | Extended tier, Mac |
| `npm run test:server` | 15.290 s | 0 | Service-free Go and vet |
| `npm run test:fast:go` | 37.873 s | 0 | Race, coverage, native validation, services and features |
| `npm run test:integration` | 5.646 s | 0 | Eight explicit service tests and the native schema |
| `npm test` | 2.834 s | 0 | 92 Node workflows |
| `npm run test:react -- --slowTestThreshold=0` | 4.123 s | 0 | Nine React integrations |
| `npm run test:profiles` | 13.252 s | 0 | Seven profile tests, three compiled bundles |
| `npm run build` | 22.375 s | 0 | Production build, lint and type checks |
| `npm run test:browser -- --add-reporter=json` | 1,274.443 s | 0 | Main matrix, 1,524 executions |
| `npm run test:design -- --add-reporter=json` | 41.457 s | 0 | 19 design catalog checks |
| `npm run test:integrations -- --add-reporter=json` | 47.026 s | 0 | 18 Relay checks |
| `npm run test:models -- --add-reporter=json` | 23.693 s | 0 | 12 hosted client checks |
| `npm run perf` | 78.592 s | 0 | 24 performance checks and 72 samples |
| Playwright, see `action-baseline` for the selection | 216.843 s | 0 | Nine full sidebar and model titles, three engines, twice |
| Playwright, see `responsive-cases` for the selection | 352.454 s | 0 | 22 selected titles, three engines, twice |
| Playwright, see `foreground-cases` for the selection | 322.824 s | 0 | 14 two-tab titles, three engines, twice |
| `npm run test:extended` | 468.573 s | 0 | Extended tier, Ubuntu |

The `$LAB`, `$GUEST` and `$CLUSTER` placeholders in the CSV replace temporary paths. Some records time audit-only wrappers, probes or fault injection in disposable copies. Their subsidiary commands and settings are described here or recorded separately. They are not project prerequisites. An empty observation denotes an invocation without a recognized test summary. The exit code is that of the actual process. Intentional failures and unsuccessful development trials remain visible.

### Selection and isolation

- **Fast.** The full Go selection uses `-count=1 -parallel=8 -tags=integration -race` with coverage. All 71 top-level cases and 103 children ran, including all eight service tests. The no-org-chart check is called by the host test and was also selected explicitly. The two production feature selections exercised 38 and 13 tests. All 52 native assertions ran. Web executed 92 workflows, nine React integrations, seven profile cases and three compiled bundles. This is 235 distinct executable checks, plus static validation.
- **Full.** Fast plus 555 distinct Playwright cases and 24 budgets gives 814 distinct executable checks. The separate Mac browser verification compared all 1,573 project/file/title keys against discovery with exactly one passing result at retry zero. Each of the original 1,570 executions remains present. The Linux and supplemental Edge rehearsals together tested 2,128 keys. Edge on a Windows runner remains a separate rollout check.
- **Desktop and mobile.** The two Chromium layout groups each check Alex Morgan, Kyle McCarthy and Kevin McCarthy in light and dark, with full and compact desktop navigation and the mobile drawer. That is 36 combinations per Chromium channel. The shared cross-engine cases cover pointer, keyboard, touch, reduced motion, invalid operations, dialogs, keyboard focus and responsive layouts where applicable. Clean contexts and the login cases keep sign-in and role selection observable. A mobile viewport cannot certify a native phone or a real onscreen keyboard.
- **Extended.** Both benchmarks add two unique checks. A fuzz target already present in fast gets more inputs. The extended browser selection ran 54 main, 24 hosted and 36 connected executions per invocation. The stress phases intentionally overlap normal tests. They are separate required passes within their tier, with no automatic retries.

### Repetitions

| Host | Go | Node | Vitest | Main browser | Hosted | Relay | Fuzz executions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mac | 109207922 | 1022052824 | 1798339775371 | 865143251 | 812729704 | 102612564 | 2,751,000 |
| Ubuntu | 1763111075 | 2296119831 | 1798346166671 | 792272986 | 568458038 | 462107020 | 1,262,316 |

Before the two Mac browser fixes, an earlier Ubuntu rehearsal also passed 1,573 cases and 555 additional Linux Edge executions. Its extended run took 480.924 s and used Go seed 1379717594, Node 514753438, Vitest 1798334978183, main browser 376232482, hosted 853156506 and Relay 835324445. It completed 1,327,750 fuzz executions. The table above uses the final source snapshot.

Each extended row gives the recorded order seeds and the execution count of its one-minute fuzz run. The initial six corpus entries also run as ordinary tests. The final commands used no retries.

- With seeds 1297, 8731 and 40357, each `go test -count=3 -shuffle=<seed> -short` exercised 147 names including children, for 1,323 passes. The three full race-enabled service runs used those same seeds with three passes each, for 1,566 case passes. The two runs of seed 1157796021 separately confirmed a generated order could be replayed with the same names and counts.
- The same three seeds shuffled all 92 Node and nine React tests independently. The original Node suite also passed all three seeds. Focused browser repetitions included 24 hosted and 36 connected executions with seed 40357. Seed 1297 covered the affected animation, breakpoint and chart checks in 132 executions. Seed 40357 also covered 14 two-tab workflows twice per engine for 84 passes. Incoming updates are checked on the other tab before the user switches to it for input. The failure table below details the additional probes. Counts for development trials should not be added to the unique inventory.
- Empty or filtered selections, focused tests, skipped cases, an unavailable service, invalid archives and a CI browser override were tested as failure paths. The named service guard rejected an incomplete run. A stored Go exclusion was reproduced and fixed. Control failures are expected nonzero results, explicitly identified in the run record.

### Workflow verification and limits

The workflow passed actionlint 1.7.12. Extracting and running the aggregate job's shell block with 625 status combinations accepted only the all-success case. The actual matrix command arguments were checked against the 2,062 main Playwright keys. The auxiliary clients contributed the remaining 66. The pinned [Node](https://nodejs.org/dist/index.json) and [Go](https://go.dev/dl/?mode=json) versions matched the release check at audit time. The freshness check also ran on both local operating systems.

GitHub's existing `modules` job covers a smaller set. The read-only audit found no protection on `main`, no active ruleset and no merge queue. **Hosted execution and required-check enforcement are incomplete.** No remote changes were made. Follow [activation after rollout](testing.md#activate-protection-after-rollout) after the expanded workflow is on the default branch. Confirm that a failed or absent prerequisite blocks the correct candidate, including prior open PRs, before relying on the check.

## Reliability findings and corrections

The original Mac browser command passed in the initial audit. A later run of the unchanged verify command and the two-worker shards exposed intermittent issues in the original tests. Linux also exposed WebKit and Chrome timing failures. They were investigated with diagnostic probes before changing the tests. The unsuccessful runs remain in the [command record](test-runs.csv). A passing repetition is evidence for that configuration only.

| Observation | Diagnosis and change | Targeted verification |
| --- | --- | --- |
| The first two-worker half failed 3 of 762. Two Chrome compact cases measured 23.875 px instead of 24 px | The pane and content were measured in separate frames. In the frame experiment all 12 simultaneous readings were 24 px, while the last mixed-frame reading was 23.890625 px. Wait for the initial sidebar transition and sample both edges together | The same 24 selected executions passed separately with one, two and four workers. The precision threshold is unchanged |
| The third failure left Firefox mobile chat on New chat after Enter | Firefox ended composition during the Enter frame in 2 of 10 fill probes and 0 of 10 ordinary key sequences. Select the previous text and type normally. Check the filtered title and focus before selection. Retain the separate IME case | 20/20 focused history and IME executions, seed 8731 |
| The next half failed 1 of 762 in Chrome on switching Agent and Catalog | A synchronous probe observed the Agent URL while Catalog was still current and the stream absent. A zero count could succeed before the route changed. Wait for each selected link before checking exit and reversal. The probe demonstrated an unsafe precondition, without proving the exact scheduling of the original failure | 18/18 across three engines, six repeats, seed 40357 |
| The first hosted request guard rejected 12 of 12 cases | The local site icon is a real asset outside the Vite chunk directory. Permit that exact same-origin GET, preserve the method and origin restrictions and serve the icon in memory for bundle tests | 24/24 hosted executions in the first repeat run. Injected external requests failed even when callers handled errors |
| An early unawaited request escaped the React guard. A separate deliberate failure with a held response also timed out in teardown | Keep interception active through cleanup, release unresolved responses before draining tracked fetches and fail on recorded transport exceptions. The initial probe exposed a genuine gap even though its process exited zero | The same unhandled request failed after correction. The synthetic assertion then failed without a teardown timeout and the following case passed |
| Initial development checks reported two TypeScript errors and a Playwright fixture lint failure | Remove use of an unavailable Promise helper, make the cleanup callback return void and avoid a fixture parameter that ESLint classified as a React Hook | Subsequent type checks and lint passed. No disabled rules or raised targets |
| A persisted Go test filter silently removed a case with an empty GOFLAGS value | An empty value falls back to settings in GOENV. Supply an explicit uncached default, check expected names and require exactly the selected repeat count | The same two tests ran with the saved exclusion in place and both ran three times with an explicit count |
| WebKit on Linux missed a mobile shortcut check and a drawer transition, 2 of 247 failures | The 390 px viewport received the key while the desktop control was still mounted. In another probe the effect started at 781 ms and resolved at 975 ms. The next animation frame arrived at 986 ms. Wait for the mobile control and active links. Observe animation creation on relevant attribute changes as well as frames and still await its real completion | A diagnostic repeated the failures in 4 of 6 executions. The revised checks passed 6 of 6 |
| Chrome on Linux lost the View action during a tap after publishing a skill, 1 of 247 failures | A notification expired between visibility and input during a long multi-tab interaction. The isolated clock probe verified visibility at 4,999 ms and expiry at 5,000 ms. Pause just before publishing, advance to 4,999 ms, activate View and resume. Preserve the destination and permission assertions | Six desktop and mobile cases across Chrome, Firefox and WebKit passed at the boundary with seed 1297. The source of the simultaneous browser stalls in the original trial was unconfirmed |
| All five keyboard drag cases missed the WebKit reorder in the second half | Moving the link changed the order of child nodes and left their attributes intact. A probe saw the transform at 544 ms, completion at 782 ms and an empty frame at 784 ms. Observe actual child moves too | Both the old and attribute-only probes failed. All 12 instrumented executions then passed. Three shuffled passes of eight cases without probes passed 24/24 |
| The Chrome chart fade test read 28 units instead of less than 27.93 | In the dark desktop layout a 19-level dot and a 9-level pane border in opposite directions shared the sample. Four of four runs reproduced it. Removing rounding only in the diagnostic returned 19. Shift the 24-pixel corner windows to a five-pixel horizontal inset to keep the outermost dots clear of the frame | The actual frame and all thresholds remain in the test. All 12 executions passed, each checking light and dark at 1,220 and 390 pixels. Removing the fade or hiding the corners failed in every engine |
| The next full Linux trial passed earlier WebKit checks but PW-241 found no transform on the open drawer | The key reached WebKit before resize and motion-preference callbacks in 5 of 8 instrumented trials. Check the rendered trigger with motion enabled on the new frame before opening the panel | The original timeline, midpoint opacity, separation of transform and geometry, reduced-motion completion and cleanup assertions remain. The same seed passed 8/8 with probes, followed by 12/12 uninstrumented checks across three engines |

### Additional findings in the original full command

The preserved source archive ran the old `npm run verify` with an empty Go result cache. It exited 1 after 1,312.167 s. The main Playwright step passed 1,520 and failed four with no skips or retries. The remaining commands in that invocation never started. Their original standalone results are in the [run record](test-runs.csv). Two failures repeated the compact 23.875 px measurement and the Firefox chat selection described above. The other two had different causes.

- **Moving dots, PW-196.** With time frozen, the compact transfer produced a departure ratio of 0.525 against a strict limit of 0.5. Twenty unseeded controls passed but the ratio varied from 0.210 to 0.400. A sweep of launch seeds 1–32 failed once. Seed 17 reproduced a ratio of 0.5024 in six of six Chrome runs at the same instant. The test now uses a reproducible sequence starting at 1 in this page alone. It retains the exact frame times and thresholds, including the initial coverage, departure, arrival, gap, fill, reversal and reduced-motion checks. The fixed input passed 18/18 across three engines. Production still draws random trajectories. Some layouts can exceed the single-frame heuristic. This test verifies direction on a fixed field and cannot establish the ratio for every possible arrangement.
- **Provider form, PW-055.** The synthetic key remained in the field and the second provider never connected. In 32 instrumented attempts all submitted, but 31 started editing during expansion and 16 pressed Save while the panel was moving. Completing that real animation on pointer down reproduced five missed submissions in 16 attempts. In one, the button moved 45 px before pointer up. The shared disclosure helper now waits for the panel to finish opening before editing. There were no mid-animation edits or presses in 24 ordinary probes or 16 with the same forced frame. Both the status and cleared-field assertions remain.
- **Recheck.** The complete nine affected titles, across three engines with two repetitions and shuffle seed 1297, passed 54/54. Separate negative controls below exercise reversal and dropped writes. The initial unseeded particle probe also includes a Vite readiness delay from staging its build one directory too deep. The server served a verified copy before any case ran. Its elapsed time is excluded from comparisons.

The initial external comparison scripts misinterpreted the Relay command package twice. Without coverage Go emits a package skip marked `[no test files]`. With coverage it emits a package pass and a zero-coverage entry. The corrected analysis allows exactly that package with no cases and checks the original events. All six measured service-free runs and both warmups contained the identical 60 named parents and 78 children, exactly once, with no named skips or failures.

Two attempts to time startup stopped inside the external probe. The first shadowed the HTTP client module and the second reused a temporary directory name between servers. After correcting the probe, five launches per server and revision verified the HTML, cookie and authenticated response. These measurements use only the completed probes.

The guest setup initially stopped on cloud-init's deprecated configuration notices. A second setup run stopped on an overbroad mount check. The final checks required a completed boot without initialization errors and inspected the filesystem type in mountinfo. There were no shared host mounts. Both nonzero setup results are in the command record. Neither ran product tests.

Other controls deliberately fail. These include corrupt tool archives, absent or non-loopback services, a narrow browser override, a bad build path, zero tests, skipped or focused declarations, test failures and missing required named checks. A failed readiness probe is distinct from a test retry. The test programs have no automatic retries. Local focused selection can report filtered cases as skipped. Release runs reject skips.

### Disposition rationale

All original named tests and negative paths remain. Expensive browser checks still exercise geometry, native input, accessibility, motion, cross-tab synchronization or the shipped bundle. New exhaustive error cases go to service and React tests. Keeping the built-browser examples checks distinct failures such as browser storage leakage, incorrect entry points and shared cookies. There is no mock-only replacement for durable writes or policy evaluation.

Use the ledger's baseline and current line ranges to review original and final assertions. A changed shared helper can affect many named cases. The disposition describes a change to a case's behavior checks or execution fixture. A common runner, global reporting change or shifted source location by itself does not turn a kept case into a refactor.

## Can the tests catch regressions?

The first 19 mutation checks used separate copies, local services and synthetic data. The underlying command had to pass before injection. Each defect had to fail for a specific reason. A compiler error, timeout or missing server would not count. Each trial restored its file in a `finally` block. The final comparisons covered all 374 files in the staged snapshot, including tests and configuration. The Node, React and service controls passed again on the restored files.

The first native policy expansion missed two cases. With 47 assertions, both dropping the drafting requirement and exchanging the model-management and usage predicates still returned success. Adding an active member without drafting rights and separate manager and auditor principals made both defects fail. The real grant matrix also caught a third incorrect relationship that the 52 native assertions alone allowed.

| Deliberate regression | Failure actually observed | Check |
| --- | --- | --- |
| Accept an extra prompt byte | An oversized request produced a result | GO-064 |
| Accept a different login after an upload began | The write returned 200 instead of 401 | GO-071 |
| Ignore the binding's registered origin | A foreign settings GET returned 200 instead of 403 | GO-066 |
| Allow all tenant rows through the read policy | The tenant could see 24 members instead of three | GO-035 |
| Permit writes without the row policy's workspace check | The foreign session insert succeeded instead of returning SQLSTATE 42501 | GO-068 |
| Drop active membership from employee access | The inactive employee grant was accepted | ZED-007, inactive Birch Sam |
| Drop the drafting grant requirement | Birch Pat could draft while active but ungranted | Zed, ZED-052 |
| Exchange model management and usage relationships | The manager lost management access | Zed, ZED-048 |
| Authorize time tracking through onboarding | Onboarding alone allowed time tracking and the time-tracking grant itself failed | GO-072 |
| Reuse the initial People authorization after reading | Employee data escaped a mid-read revocation | GO-069 |
| Return 400 for a revision conflict | A losing concurrent writer returned the wrong status | GO-035, GO-067 |
| Commit an aborted reservation | Ledger or balance rows survived rollback | GO-068 |
| Apply the ledger trigger to only the member | One pending balance appeared instead of two | GO-068 |
| Publish a local snapshot before the storage write | The failed write changed the visible snapshot | NODE-090 |
| Optimistically pause the confirmed seat on a failed save | A paused indicator was visible despite rejection | REACT-009 |
| Retain management after HTTP 403 | Switches remained available after denial | REACT-007 |
| Follow a provider credential redirect | The network guard caught a second POST to the redirect destination | REACT-004 |
| Let a usage-only administrator manage models | The workspace model control remained available | REACT-007 |
| Remove contact form trimming | The submitted name retained surrounding spaces | REACT-001 |
| Remove the chart fade | Chrome, Firefox and WebKit reported corner contrast of 54 or 55 instead of less than 57% of the center | PW-328 |
| Remove the minimum opacity from the same grid | All three engines measured zero contrast for a corner instead of more than 28% of the center | PW-328 |
| Reverse the compact Agent stream | The starting side retained more opacity than the departure threshold in each engine | PW-196 |
| Drop the valid second provider submission | All three engines still saw an unconnected Anthropic card | PW-055 |

All 23 distinct defects were detected after the corrections. The two grid controls used temporary screenshot CSS in a separate Linux checkout. Each failed on the stated pixel comparison in all three engines. After each trial the test file was restored and compared byte for byte. These two controls appear as `linux-grid-nofade` and `linux-grid-nofloor`. This targeted exercise only measures the named defects. The [command record](test-runs.csv) identifies the two policy controls as `policy-pre-*` and `policy-strengthened-*`. The two `action-mutant-*` runs used a separate Mac copy, rebuilt after each injected defect. The unmodified build matched the original 41 files. Both mutations failed at the intended assertions with all three engines and the files were restored byte for byte. The other controls are `mutations-final-*` and `mutations-check-*`. Four earlier frontend trials exercised the same defects and count only once.

## Coverage and package timings

Identical Go production blocks were measured with `-count=1 -parallel=8 -race -tags=integration` and atomic coverage, real services and the same toolchain. The original service tests used environment variables directly. The current code includes them through the tag. **1,522 → 1,537 of 1,891 statements** were hit. 15 previously uncovered statements were exercised and 0 previously hit statements were missed. The gains include model route registration, 404 and 405 responses, usage settlement, invalid requests and the Relay 401 and 503 paths. The package clocks may overlap. They include the race runtime. The Relay command package has no test files. Go reports time for producing its zero-coverage entry. The connected browser suite executes that binary separately.

| Go package | Cases before | Cases after | Seconds before | Seconds after | Statements before | Statements after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `agent` | 8 | 10 | 1.677 | 1.684 | 97.3% | 97.3% |
| `authz` | 7 | 9 | 2.139 | 2.254 | 95.2% | 95.2% |
| `composition` | 7 | 7 | 2.578 | 2.429 | 89.8% | 89.8% |
| `delivery` | 1 | 1 | 1.606 | 2.443 | 100.0% | 100.0% |
| `host` | 6 | 6 | 6.044 | 9.313 | 100.0% | 100.0% |
| `models` | 6 | 10 | 3.529 | 3.626 | 81.7% | 84.2% |
| `people` | 3 | 3 | 2.760 | 3.839 | 91.5% | 91.5% |
| `relay` | 19 | 20 | 19.484 | 15.495 | 78.6% | 78.9% |
| `relay-local` | 0 | 0 | 0.363 | 0.413 | 0.0% | 0.0% |
| `resourceid` | 1 | 1 | 3.439 | 3.776 | 75.0% | 75.0% |
| `workspace` | 4 | 4 | 3.684 | 3.758 | 100.0% | 100.0% |
| **Total** | **62** | **71** | — | — | **80.5%** | **81.3%** |

Node coverage of the same 28 compiled domain files stayed at 2,403/2,567 lines (93.61%), 1,493/1,577 branches (94.67%) and 300/326 functions (92.02%). The before and after compiled core trees matched. React has no historical coverage profile. Its evidence is the nine behavioral checks, fixture comparison with the real HTTP response and controlled failures. Line counts cannot establish permission boundaries or durable state.

## Completion and remaining work

**Verified locally.** The inventory, retained assertions, original and new selections, clean tiers, real service semantics, both authorization outcomes, ordering, fixtures, temporary mutation restoration and artifact contents were checked. The [run record](test-runs.csv) has 591 measured samples, including discovery and negative controls. All changes remain local. No production defect was silently corrected to make a test pass.

**Independent review.** A second read-only review of all 62 changed files reconciled 591 measured commands and 819 ledger rows with the saved evidence. It confirmed the Go filter and policy fixes, per-project case selections, coverage changes and intended failure reasons for all 23 negative controls. It reported no remaining blocker in the local change. The reviewer inspected sources and recorded results without rerunning the suites or contacting GitHub.

**Incomplete outside the worktree.** A Linux rehearsal does not validate Windows, actual GitHub Actions context or repository protection. The hosted four- and ten-minute objectives, total runner minutes, cache hit rates, transfer costs and real queue latency remain unmeasured. The original job's runner minutes are a historical baseline for much narrower work. The shipped demo does not certify real identity recovery, live providers or production data.

**Recommendations after rollout.** Verify the complete workflow on a fresh PR and a deliberately failing candidate before requiring `modules`. Record queue delay, cache misses, per-project time and runner minutes over representative PRs. If the critical path exceeds ten minutes, rebalance the slowest browser using measured hosted case durations and compare the extra setup and cost before adding capacity. Repeat stability checks after engine or runner upgrades. Revisit database templates only if migrations become a material part of startup.

## Slowest individual checks and files

The next tables rank test time by name and aggregate time by file. Browser project runs count separately. Go parent times include their children. The Go tables and ledger use the matched instrumented runs, with the separate no-org-chart check identified in the ledger. A browser timing is recorded per project, in milliseconds, in the CSV. An empty time means no attributable timer, such as an individual Zed expression or budget inside a combined command. A recorded zero can be below the timer resolution. No execution time is inferred from a listing.

### Original top 20

| Source | Test or project and case | Seconds | Result |
| --- | --- | ---: | --- |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kevin McCarthy / dark / compact sidebar | 40.017 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kevin McCarthy / light / compact sidebar | 38.945 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kevin McCarthy / dark / desktop | 38.372 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kevin McCarthy / light / desktop | 37.326 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kevin McCarthy / light / mobile | 28.542 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kevin McCarthy / dark / mobile | 28.192 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kyle McCarthy / light / compact sidebar | 18.073 | passed |
| `tests/dashboard.spec.ts:3711` | firefox / Desktop Agent models / skill actions submit a private copy for admin review and publication | 17.929 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kyle McCarthy / dark / desktop | 17.851 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kyle McCarthy / light / desktop | 17.538 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Kyle McCarthy / dark / compact sidebar | 17.280 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Alex Morgan / light / compact sidebar | 16.591 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Alex Morgan / light / desktop | 16.038 | passed |
| `tests/dashboard.spec.ts:3711` | chrome / Mobile Agent models / skill actions submit a private copy for admin review and publication | 15.747 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Alex Morgan / dark / compact sidebar | 15.623 | passed |
| `tests/dashboard.spec.ts:8642` | chrome / Navigation and settings / Alex Morgan / dark / desktop | 15.465 | passed |
| `tests/dashboard.spec.ts:3711` | chrome / Desktop Agent models / skill actions submit a private copy for admin review and publication | 14.654 | passed |
| `tests/dashboard.spec.ts:9568` | chrome / Workspace views / Kevin McCarthy / light / compact sidebar | 14.580 | passed |
| `tests/dashboard.spec.ts:3711` | webkit / Mobile Agent models / skill actions submit a private copy for admin review and publication | 14.518 | passed |
| `tests/dashboard.spec.ts:3711` | firefox / Mobile Agent models / skill actions submit a private copy for admin review and publication | 14.501 | passed |

| File | Executions | Aggregate seconds |
| --- | ---: | ---: |
| `tests/dashboard.spec.ts` | 826 | 3127.961 |
| `tests/workspace.spec.ts` | 106 | 391.942 |
| `tests/relayMessages.spec.ts` | 138 | 290.361 |
| `tests/relayComposer.spec.ts` | 75 | 199.174 |
| `tests/overlays.spec.ts` | 99 | 187.930 |
| `tests/agentAccess.spec.ts` | 24 | 137.336 |
| `tests/design.spec.ts` | 53 | 126.591 |
| `tests/people.spec.ts` | 43 | 89.904 |
| `tests/emoji.spec.ts` | 30 | 86.016 |
| `tests/viewport.spec.ts` | 54 | 71.082 |
| `tests/site.spec.ts` | 45 | 65.040 |
| `tests/settingsNavigation.spec.ts` | 18 | 55.092 |
| `tests/design.preview.ts` | 19 | 54.510 |
| `tests/relay.live.ts` | 15 | 51.504 |
| `tests/navigation.spec.ts` | 7 | 30.063 |
| `tests/models.hosted.ts` | 12 | 14.078 |
| `tests/paneMotion.spec.ts` | 6 | 10.939 |
| `apps/api/internal/relay/store_test.go` | 4 | 7.270 |
| `apps/api/internal/relay/groups_test.go` | 6 | 4.680 |
| `tests/profiles.test.mjs` | 7 | 3.573 |

### Revised top 20

| Source | Test or project and case | Seconds | Result |
| --- | --- | ---: | --- |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kevin McCarthy / light / compact sidebar | 38.780 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kevin McCarthy / light / desktop | 38.535 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kevin McCarthy / dark / desktop | 38.461 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kevin McCarthy / dark / compact sidebar | 38.250 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kevin McCarthy / dark / mobile | 28.548 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kevin McCarthy / light / mobile | 28.012 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kyle McCarthy / dark / desktop | 18.643 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kyle McCarthy / light / desktop | 18.226 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kyle McCarthy / light / compact sidebar | 18.013 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Kyle McCarthy / dark / compact sidebar | 17.976 | passed |
| `tests/dashboard.spec.ts:3749` | firefox / Desktop Agent models / skill actions submit a private copy for admin review and publication | 17.870 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Alex Morgan / light / desktop | 16.327 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Alex Morgan / dark / desktop | 16.286 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Alex Morgan / dark / compact sidebar | 15.977 | passed |
| `tests/dashboard.spec.ts:3749` | chrome / Desktop Agent models / skill actions submit a private copy for admin review and publication | 15.698 | passed |
| `tests/dashboard.spec.ts:3749` | chrome / Mobile Agent models / skill actions submit a private copy for admin review and publication | 15.661 | passed |
| `tests/dashboard.spec.ts:8708` | chrome / Navigation and settings / Alex Morgan / light / compact sidebar | 15.492 | passed |
| `tests/dashboard.spec.ts:3749` | firefox / Mobile Agent models / skill actions submit a private copy for admin review and publication | 14.587 | passed |
| `tests/dashboard.spec.ts:3749` | webkit / Mobile Agent models / skill actions submit a private copy for admin review and publication | 13.935 | passed |
| `tests/dashboard.spec.ts:2547` | firefox / a repeat click reverses navigation from its current position | 13.889 | passed |

| File | Executions | Aggregate seconds |
| --- | ---: | ---: |
| `tests/dashboard.spec.ts` | 826 | 3134.387 |
| `tests/workspace.spec.ts` | 106 | 390.780 |
| `tests/relayMessages.spec.ts` | 138 | 293.290 |
| `tests/relayComposer.spec.ts` | 75 | 188.354 |
| `tests/overlays.spec.ts` | 99 | 178.939 |
| `tests/agentAccess.spec.ts` | 24 | 131.943 |
| `tests/design.spec.ts` | 53 | 118.732 |
| `tests/people.spec.ts` | 43 | 90.288 |
| `tests/emoji.spec.ts` | 30 | 83.067 |
| `tests/relay.live.ts` | 18 | 75.678 |
| `tests/site.spec.ts` | 45 | 71.912 |
| `tests/viewport.spec.ts` | 54 | 70.913 |
| `tests/settingsNavigation.spec.ts` | 18 | 59.047 |
| `tests/design.preview.ts` | 19 | 47.110 |
| `tests/navigation.spec.ts` | 7 | 32.388 |
| `apps/api/internal/relay/groups_test.go` | 6 | 18.190 |
| `apps/api/internal/relay/store_test.go` | 4 | 15.900 |
| `tests/models.hosted.ts` | 12 | 15.163 |
| `tests/paneMotion.spec.ts` | 6 | 10.969 |
| `apps/api/internal/relay/http_test.go` | 4 | 6.680 |

## Changed files

### Verification workflow

- [`.github/workflows/verify.yml`](../.github/workflows/verify.yml)

### Documentation and audit

- [`README.md`](../README.md)
- [`apps/api/README.md`](../apps/api/README.md)
- [`docs/architecture.md`](../docs/architecture.md)
- [`docs/test-coverage.csv`](../docs/test-coverage.csv) (new)
- [`docs/test-optimization.md`](../docs/test-optimization.md) (new)
- [`docs/test-runs.csv`](../docs/test-runs.csv) (new)
- [`docs/testing.md`](../docs/testing.md) (new)
- [`docs/validation.md`](../docs/validation.md)
- [`infra/spicedb/README.md`](../infra/spicedb/README.md)

### Go test sources

- [`apps/api/internal/agent/policy_test.go`](../apps/api/internal/agent/policy_test.go)
- [`apps/api/internal/agent/report_test.go`](../apps/api/internal/agent/report_test.go)
- [`apps/api/internal/agent/request_test.go`](../apps/api/internal/agent/request_test.go) (new)
- [`apps/api/internal/authz/people_integration_test.go`](../apps/api/internal/authz/people_integration_test.go) (new)
- [`apps/api/internal/authz/people_test.go`](../apps/api/internal/authz/people_test.go)
- [`apps/api/internal/authz/spicedb_integration_test.go`](../apps/api/internal/authz/spicedb_integration_test.go) (new)
- [`apps/api/internal/authz/spicedb_test.go`](../apps/api/internal/authz/spicedb_test.go)
- [`apps/api/internal/composition/guard_test.go`](../apps/api/internal/composition/guard_test.go)
- [`apps/api/internal/host/profiles_test.go`](../apps/api/internal/host/profiles_test.go)
- [`apps/api/internal/models/change_test.go`](../apps/api/internal/models/change_test.go)
- [`apps/api/internal/models/models_test.go`](../apps/api/internal/models/models_test.go)
- [`apps/api/internal/models/postgres_contract_test.go`](../apps/api/internal/models/postgres_contract_test.go) (new)
- [`apps/api/internal/models/postgres_integration_test.go`](../apps/api/internal/models/postgres_integration_test.go) (new)
- [`apps/api/internal/relay/bindings_test.go`](../apps/api/internal/relay/bindings_test.go)
- [`apps/api/internal/relay/groups_test.go`](../apps/api/internal/relay/groups_test.go)
- [`apps/api/internal/relay/http_test.go`](../apps/api/internal/relay/http_test.go)
- [`apps/api/internal/relay/ids_test.go`](../apps/api/internal/relay/ids_test.go)
- [`apps/api/internal/relay/store_test.go`](../apps/api/internal/relay/store_test.go)
- [`apps/api/internal/relay/threads_test.go`](../apps/api/internal/relay/threads_test.go)

### Authorization fixture

- [`infra/spicedb/demo.yaml`](../infra/spicedb/demo.yaml)

### Root commands and dependencies

- [`package-lock.json`](../package-lock.json)
- [`package.json`](../package.json)
- [`tsconfig.json`](../tsconfig.json)

### Browser checks and harness

- [`playwright.config.ts`](../playwright.config.ts)
- [`playwright.models.config.ts`](../playwright.models.config.ts)
- [`playwright.relay.config.ts`](../playwright.relay.config.ts)
- [`tests/dashboard.spec.ts`](../tests/dashboard.spec.ts)
- [`tests/demoNetwork.ts`](../tests/demoNetwork.ts) (new)
- [`tests/design.spec.ts`](../tests/design.spec.ts)
- [`tests/emoji.spec.ts`](../tests/emoji.spec.ts)
- [`tests/models.hosted.ts`](../tests/models.hosted.ts)
- [`tests/motion.ts`](../tests/motion.ts)
- [`tests/people.spec.ts`](../tests/people.spec.ts)
- [`tests/relay.live.ts`](../tests/relay.live.ts)
- [`tests/relayServer.ts`](../tests/relayServer.ts) (new)
- [`tests/requireBrowserTests.ts`](../tests/requireBrowserTests.ts) (new)
- [`tests/site.spec.ts`](../tests/site.spec.ts)
- [`tests/workspace.spec.ts`](../tests/workspace.spec.ts)

### Test utilities and profile commands

- [`scripts/check-profiles.mjs`](../scripts/check-profiles.mjs)
- [`scripts/performance.mjs`](../scripts/performance.mjs)
- [`scripts/profile.mjs`](../scripts/profile.mjs)
- [`scripts/test-build.mjs`](../scripts/test-build.mjs) (new)
- [`scripts/test-go.mjs`](../scripts/test-go.mjs) (new)
- [`scripts/test-node.mjs`](../scripts/test-node.mjs) (new)
- [`scripts/test-services.mjs`](../scripts/test-services.mjs) (new)
- [`scripts/test-tools.mjs`](../scripts/test-tools.mjs) (new)

### React tests and API fixture

- [`tests/fixtures/model-responses.json`](../tests/fixtures/model-responses.json) (new)
- [`tests/frontend/contact.test.tsx`](../tests/frontend/contact.test.tsx) (new)
- [`tests/frontend/models.test.tsx`](../tests/frontend/models.test.tsx) (new)
- [`tests/frontend/server.ts`](../tests/frontend/server.ts) (new)
- [`tests/frontend/setup.ts`](../tests/frontend/setup.ts) (new)
- [`vitest.config.ts`](../vitest.config.ts) (new)
