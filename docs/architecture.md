# Working on Codename

One repository contains two build targets. The [web app](../apps/web/) produces static files for the site and dashboard. The [Go module](../apps/api/) supplies features to one HTTP host. A feature is an in-process package with an explicit contract. Adding a tab does not require a new network service, container or database.

## First run

1. Install the Node.js LTS version in [`.nvmrc`](../.nvmrc) and npm. Install Go using the `toolchain` in [go.mod](../apps/api/go.mod) for API work. The root is the working directory on macOS, Linux and Windows.
2. Run `npm run setup` to install the locked workspace dependencies and verify Go modules. For web-only work, `npm ci` is enough.
3. Run `npm run dev`. Open the URL Vite prints and sign in to the synthetic workspace. Use separate tabs for different demo users. No keys are required. Live Server and Pages both use `dist/` after `npm run build`.
4. Run `npm test`, `npm run check` and `npm run test:server`. For browser tests, first run `npx playwright install` or `npx playwright install --with-deps` on a fresh Linux runner. See [verification](../README.md#verification).
5. For a connected demo use the [loopback-only Relay harness](../apps/api/README.md). The [read-only SpiceDB lab](../infra/spicedb/README.md) is optional. Both validation gates exercise [private PostgreSQL and SpiceDB instances](testing.md#real-services) with disposable test data.

Keep one root npm lockfile. Add a browser dependency with `npm install -w @codename/web <package>`. Root dependencies support cross-project tooling. Use `go -C apps/api get` and `go -C apps/api mod tidy` for Go dependencies. See [.env.example](../.env.example) for optional public build settings. Set them in the repository root. Never place server credentials in `VITE_*`, browser storage, static assets or build profiles.

## Release selection

[config/profiles.ts](../config/profiles.ts) owns release names, feature dependencies and the mapping to Go build tags. The default is `full`. The initial `mvp` example omits Agent. Change the list to match the intended release. Unknown names fail the build. Omit whole modules or individual registered features.

| Feature | Web boundary | Go behavior when omitted |
| --- | --- | --- |
| `agent` | Agent views, skills, model administration, commands and connected clients | Exclude Agent, generated UI policy, provider connections and ledger |
| `relay` | Conversations, chat commands, connected client, preferences and emoji picker | Exclude Relay and its local launcher |
| `finance` | Overview, financing and purchase approvals | Web demo only |
| `procurement` | Materials, suppliers, order views and request creation | Web demo only |
| `people` | People views, including the chart | Exclude People |
| `orgChart` | Chart editor, viewer and chart styles | Keep other People reads |

```sh
npm run build:mvp
npm run test:profile -- --profile mvp
npm run build:profile -- --omit relay,orgChart
npm run build:profile -- --profile full
npm run test:profiles
```

The profile build type-checks the full source, compiles the selected Go packages and writes the selected web bundle to `dist/`. It does not deploy or start a backend. `npm run build` is the web-only equivalent for Pages. The two tools read `CODENAME_PROFILE` and `CODENAME_OMIT` from the process environment for development and automation. Set them before starting Vite. Restart after changing the selection. The CLI flags work across shells. An omitted feature can be restored with a rebuild from the same source revision.

Shared authentication contracts, settings, notification infrastructure and snapshot readers remain in the shell. Some shared CSS and data types describe multiple features. The demo keeps existing IDs, grants and history so switching profiles is reversible. Removing a module from a release does not erase its stored data. Treat demo data as public. Never ship customer records in a build.

The purchase lifecycle crosses two modules. Procurement owns submission and fulfillment. Finance owns review. A procurement-only demo cannot approve new requests. A finance-only demo can review existing requests without opening a purchasing view. Neither build bypasses approvals. Relay skill history needs both Agent and Relay.

### Adding a replaceable feature

1. Give it a stable key in [the feature type](../apps/web/src/core/features.ts) and profile registry. Express parent dependencies there. Keep account, shell and access contracts independent of optional implementation packages.
2. Put components and styles in `apps/web/src/modules/<feature>/`. Give the shell a small public entry point. Register the route in [navigation](../apps/web/src/shell/modules.ts). Check saved homes, direct URLs, shortcuts, permissions, notifications and cross-module links. Use a typed command handler for writes and a separate reader for data. Put transport details behind the module boundary.
3. Resolve omitted entries at build time in [the web build](../apps/web/build/). A hidden button alone still ships code. Cover dynamic imports and CSS. Make unsupported commands reject. Keep snapshot compatibility for data that must survive removal.
4. In Go, give the feature an `internal/<feature>` package, scoped storage and typed dependencies. Where an HTTP API exists, register its routes through [host.New](../apps/api/internal/host/host.go). Keep the host independent of feature imports. An unselected feature registers no routes. Include its Go exclusion tag in the profile registry and [dependency checks](../apps/api/internal/host/profiles_test.go).
5. Exercise the full release, the release without the feature, and combinations with adjacent modules. Extend the [profile tests](../tests/profiles.test.mjs), [compiled bundle checks](../scripts/check-profiles.mjs) and permission tests. Verify both administrator and restricted users. Before releasing, rebuild the target selection explicitly.

## Tenant and authorization boundaries

Build selection sets the maximum deployed surface. Per-workspace entitlements, user grants and object permissions are separate server decisions. Serve one shared build to multiple tenants when the same modules are available. A customer's feature entitlements must be enforced on the server even if their browser sends a direct request.

- **Ingress.** [Workspaces](../apps/api/internal/host/workspaces.go) takes a registry of canonical HTTPS origins and a trusted context lookup. A trusted ingress adapter must establish the origin and reject unrecognized hosts. Do not trust a forwarded header from the public network. The router checks for an exact host match before passing the request to a tenant handler. [Hosted Relay](../apps/api/README.md#connect-a-workspace-host) can serve one immutable bundle across origins. Only the public workspace ID in the HTML varies. Keep a distinct origin for each tenant so browser storage stays isolated.
- **Session.** [Resolve](../apps/api/internal/workspace/access.go) checks the workspace, origin, actor and active membership together. Revalidate before writes and when processing queued work or delivering events. A client workspace or user ID can only be compared against the verified identity. Profile switching in the static demo provides no authentication.
- **Authorization.** Use [SpiceDB](https://authzed.com/docs/spicedb/getting-started/discovering-spicedb) for relationships and permission checks. The [Go adapter](../apps/api/internal/authz/) checks specific server-selected grants and fails closed on denial, timeout, caveats or malformed results. A scoped People reader demonstrates integration. Keep model, capability and data grants separate. Check row and field visibility in the reader. The adapter never trusts model output to choose permissions. See the [schema and local validation guide](../infra/spicedb/README.md).
- **Storage.** Start with pooled PostgreSQL, one application pool and a separate migration owner. Include `workspace_id` in unique constraints, foreign keys, queries, idempotency keys and cache keys. Set tenant context locally inside the transaction before reads or writes. Use a least-privileged runtime role without ownership, superuser or `BYPASSRLS`. The [models schema](../apps/api/internal/models/schema.sql) already enforces [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html). Scope file access, object keys, websocket subscriptions and background work to the verified workspace too. A [UUIDv7](../README.md#record-ids) alone conveys no authority.
- **Isolation tests.** Reuse actor and command IDs in different workspaces. Test unregistered hosts, spoofed headers, a valid session for another tenant, stale membership, denied grants and scoped data reads. Run live database tests as the runtime role. Include concurrent requests and pool connection reuse. Recheck revocations before returning data.

## Initial AWS footprint

Use the [AWS Free Tier](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier.html) for a synthetic pilot. Eligibility, credits, expiry and available services depend on the account and region. Check those before choosing resources. Estimate compute, storage, IPv4, backups, log retention and outbound data separately. Set low actual and forecast alerts in [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html). Billing updates can lag usage.

- Keep the public demo on the existing static host. For a private pilot, start with one small supported compute instance, one Go application process and a shared PostgreSQL database. Serve built assets from the same origin as the API. Choose a database host and size only after pricing and measuring the load. Keep the database and authorization endpoint private. Use a restricted instance role, encrypted storage and managed secret injection.
- Keep the application stateless where practical. The current local Relay adapter owns a single-writer file store. It requires durable storage and a restore plan. Do not run independent writers against copies of that file. Replace this adapter or implement a tested routing strategy before scaling horizontally.
- SpiceDB is a separate authorization dependency. The in-memory fixture is disposable. Before relying on it, provide a durable datastore with separate credentials, private authenticated transport and a trusted writer for membership, grants and revocation. Size it together with PostgreSQL and the host. If the pilot cannot support them safely, keep protected operations disabled.
- Before real customer data, implement production ingress and identity, provision and reconcile relationships, test backups and restores, measure peak resource use and evaluate failure recovery. See the [release checklist](implementation-readiness.md). No AWS resources are created by setup, builds or tests.

## Toolchain maintenance

Use the current [Node LTS](https://nodejs.org/en/download) and [supported Go release](https://go.dev/doc/devel/release). Update the Node pin and compatible engine range together. Keep the Go patch pinned in `go.mod`. The scheduled workflow compares those pins with upstream toolchains. Review dependency updates and lockfile changes with the full suite. React, Tailwind, TypeScript and Vite use their own release schedules. Test major upgrades separately, including [Vite's support policy](https://vite.dev/releases).
