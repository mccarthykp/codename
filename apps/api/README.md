# Codename API

One [Go module](go.mod) contains the workspace services. Only [relay-local](cmd/relay-local/main.go) starts a listener. It binds to loopback for synthetic tests and registers Relay alone. Keep customer records, live inference and publication disabled until the [host checks](../../docs/agent-architecture.md#acceptance-checks-and-next-steps) pass.

## Assemble a host

[host.New](internal/host/host.go) takes explicitly configured modules and returns a fresh HTTP mux. Each module implements `Routes` and validates its own dependencies. The host has no feature imports, global registrations or default endpoints. Omitting an argument and its import removes that feature from the executable. Missing dependencies and duplicate routes fail startup.

- [Relay](internal/relay/http.go) accepts a `relay.Config` with a pinned origin, verified sessions, active membership checks and storage. The local launcher demonstrates this wiring.
- [Workspace models](internal/models/http.go) accepts a `*models.Service` with its own store and authenticator. Only a qualified HTTPS host should pass both modules to `host.New(relayConfig, modelService)`. Provider calls require additional dependencies and policy checks.
- [People](internal/people/read.go) provides scoped reads without an HTTP route. [Agent](internal/agent/contracts.go) and [composition](internal/composition/guard.go) provide skill and preview contracts. They do not publish generated content.

To add a module, keep business logic and data access under its own `internal/` package. Return fixed routes from a typed configuration. Wire it only into commands that need it. Keep shared identity and access primitives independent of feature packages. Test both inclusion and omission in [the dependency checks](internal/host/profiles_test.go).

### Build profiles

Run `npm run build:mvp` from the repository root to apply the shared [profile configuration](../../config/profiles.ts) to both the web and Go builds. The default Go build compiles all libraries. Use Go build tags to omit modules across a whole build, including their tests. The single `go.mod` still pins dependencies for all profiles.

| Tag | Excluded packages |
| --- | --- |
| `noagent` | Agent, preview composition, workspace models and provider adapters |
| `nomodels` | Workspace models, metering and provider adapters. Keeps offline Agent contracts. |
| `norelay` | Relay and its local launcher |
| `nopeople` | All People reads |
| `noorgchart` | Org Chart only. Other People views remain available. |

```sh
go -C apps/api build ./...
go -C apps/api build -tags noagent ./...
go -C apps/api test -tags noagent ./...
go -C apps/api test -tags norelay ./...
go -C apps/api test -tags noorgchart ./internal/people
go -C apps/api test -tags noagent,norelay,nopeople ./...
go -C apps/api list -deps -tags noagent ./cmd/relay-local
```

### Shared workspace hosts

A build profile applies to the entire executable. For a shared AWS deployment, construct a mux per registered HTTPS origin and combine them with [host.Workspaces](internal/host/workspaces.go). The registry is copied at startup. Supply a server-owned callback that reads the canonical origin from trusted ingress middleware in the request context. Pin the original host through the proxy. The router rejects absent attestations, unregistered origins and mismatched hosts. It ignores forwarding headers. The application must still authenticate every request.

```go
handler, err := host.Workspaces(map[string]http.Handler{
    "https://east.example": eastMux,
    "https://west.example": westMux,
}, ingress.VerifiedOrigin)
if err != nil {
    return err
}
```

Use [workspace.Resolve](internal/workspace/access.go) to join the registered origin, verified login and current membership. [SpiceDB](../../infra/spicedb/README.md) can optionally narrow a verified directory lookup with additional permission checks. Keep the workspace and actor together for storage, delivery, cache keys and jobs. Reject stale memberships and unavailable authorization checks. The [two-tenant test](internal/host/relay_test.go) reuses the same user and retry IDs against shared storage and rejects credentials from the other workspace.

The host library supplies routing only. It creates no cloud resources and has no production ingress or sign-in adapter. The loopback demo bypasses this router and cannot authenticate customer traffic.

## Workspace models

The static dashboard accepts only `demo-key`. Use synthetic data until the [host and provider checks](../../docs/agent-architecture.md#acceptance-checks-and-next-steps) pass. The [Go service](internal/models/http.go) supplies settings, a monthly ledger and a text help adapter. Nothing mounts it by default. The demo profile switcher and the local Relay server cannot authenticate this service.

### Install and bind the service

1. Apply [schema.sql](internal/models/schema.sql) once to an isolated PostgreSQL database as a migration owner. Give the application a separate, non-owner role without superuser or `BYPASSRLS`. Keep schema creation privileges away from the runtime role. Grant the model service only the reads and writes it needs. Keep identity and session provisioning in the trusted host. The [store](internal/models/store.go) binds `app.workspace` with transaction-local `set_config` from the verified tenant. All six tables enforce row-level security. Never accept a workspace ID or grants from incoming JSON or untrusted headers.
2. Use one `ai_workspaces` row per registered HTTPS origin. Create each membership with one `ai_members` insert. An active member inherits the default allowance via a null value and starts with no grants. Enable AI features to give permanent admins the Agent interface. Explicitly assign `models.codename.use` or `models.workspace.use` to other members. Inference still requires a matching model grant and a separate skill capability, including `agent.docs` for product help. Key and limit changes require both permanent admin status and `models.manage`. Viewing usage requires permanent admin status and `models.usage.read`. Manage role and grant changes in PostgreSQL. No provider account, directory sync, invite or vendor administration credential is involved.
3. Store the SHA-256 digest of the host's high-entropy session handle as binary `ai_sessions.login_hash`. Bind the row to its workspace and member and set `expires_at` to the earliest session or grant expiry. Delete sessions on sign-out. Setting `ai_members.is_enabled=false` revokes that membership's sessions with a database trigger. Deleting a membership cascades to sessions. The dashboard host must consult this session store on each request or invalidate its own sessions in the same transaction. Re-enabling a member requires a new login. Never recycle member IDs. Historical spend survives removal.
4. Pass a `pgxpool.Pool` and a secret 32-byte encryption key to `models.New`. Obtain the key from a server secret manager. Back it up and test key rotation and restore before launch. AES-256-GCM binds each credential to the workspace and provider. Exclude request bodies, prompts, answers, authorization headers and database parameters from logs and traces. No stored provider key is returned to the client.
5. Mount the service behind same-origin HTTPS and the host's session and CSRF middleware. The `Authenticate` callback must validate the session cookie, resolve the registered tenant from trusted ingress and supply `models.Identity{WorkspaceID: tenant, Binding: workspace.Binding{Origin: origin, LoginID: sessionHandle}}`. Set the dashboard build flag `VITE_WORKSPACE_MODELS=server` only for this host. Never set any Vite variable to a secret. Keep the static demo profile switcher and fixture data out of a customer build.

```go
store, err := models.New(pool, encryptionKey)
if err != nil {
    return err
}
service := &models.Service{Store: store, Authenticate: authenticatedWorkspace}
mux, err := host.New(service)
if err != nil {
    return err
}
```

| Relative to `/api/agent/models` | Operation |
| --- | --- |
| GET on the base path | Read authorized admin settings and current UTC month totals. |
| POST on the base path | Apply one revision-checked change. An outdated revision or billing month returns 409. |
| GET `/available` | Return the verified user ID, workspace switch, effective Agent options and permitted provider models for this session. |
| POST `/explain` | Accept an [Agent request](../../docs/agent-architecture.md) for `/codename-docs` only. No tools or business data. |

Post changes as UTF-8 JSON with the current revision and [only the fields for the selected action](internal/models/change.go). Supply the exact field names once. To restore the workspace default for a seat, send `"allowanceMicroUsd": null`. Omitting the field rejects the change. After an interrupted save, read the current revision before deciding whether to retry.

The setup above leaves inference off. For approved synthetic tests, provide `Registry`, `Policy`, `Docs` and an explicit simulated `Transport` as in [models_test.go](internal/models/models_test.go). Bind a server-owned route to a supported catalog target and exact revision. Keep policy lookups local and bounded. Both permission and model checks run again at reservation and before delivery. Never use a client-supplied URL or provider ID for dispatch. Approved transports must validate TLS and must not follow redirects, retry requests or log secrets. Browser Send stays disabled until host qualification.

### Provisioning a member

Run these parameterized statements in the same host transaction after authorizing the membership change. Supply the verified workspace ID as `$1`, the stable member ID as `$2`, and the display name, role ID and role label as `$3` through `$5`. The workspace must already exist. Supply a `grants` column for explicit assignments. Omitting it gives the member an empty grant list from the initial schema.

```sql
SELECT set_config('app.workspace', $1, true);
INSERT INTO ai_members (workspace_id, user_id, display_name, role_id, role_name)
VALUES ($1, $2, $3, $4, $5);
```

To deactivate a member, bind the same workspace in a new authorized transaction and execute the update below. The session trigger and membership change commit together.

```sql
UPDATE ai_members SET is_enabled = false
WHERE workspace_id = $1 AND user_id = $2;
```

### Keys and billing

- One OpenAI project service-account key (`sk-proj-`) and one Anthropic workspace key (`sk-ant-api03-`) can coexist. The UI and server reject other formats, including organization Admin keys. A prefix check cannot prove key validity, ownership or scopes. Give each key inference permissions only. Saving a replacement preserves switches, models, allowances and spend. Revoke the old key in the provider console after rotation.
- Set provider backstops for the customer's [OpenAI project](https://help.openai.com/en/articles/9186755-managing-your-work-in-the-api-platform-with-projects) and [Anthropic workspace](https://platform.claude.com/docs/en/manage-claude/workspaces). Account for other API traffic and possible enforcement delay. Both providers share one app cap. It starts at $0, with a $15 default monthly allowance per member. Overrides persist. Top-ups expire at the next UTC month. Pausing a member blocks model calls without revoking their dashboard session. Resetting an allowance preserves charged and outstanding amounts.
- Caps use integer micro-dollars. The [rate card](internal/models/ledger.go) stores integer nano-dollars per token to preserve fractional micro-dollars, including cache hits. Check [OpenAI pricing](https://developers.openai.com/api/docs/pricing) and [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing) against the customer's actual billing terms before enabling a model. Version changes must retain old rates for reconciliation. Only standard text, bounded input and output and known revisions are supported. Cache writes, tools, images, long context and premium tiers need separate pricing and qualification.
- Each attempt reserves the approved input ceiling at the uncached rate and the maximum output cost. A short PostgreSQL transaction serializes reservations within the tenant. Both monthly totals include pending calls across all instances. An exhausted allowance, workspace budget or concurrency limit returns 429 before dispatch. No database lock is held during inference. Reusing a request ID cannot cause a second dispatch.
- The adapters send the same 64-character SHA-256 digest of the workspace and member IDs, separated by a zero byte, as OpenAI [`safety_identifier`](https://developers.openai.com/api/docs/guides/safety-checks) or Anthropic [`metadata.user_id`](https://platform.claude.com/docs/en/api/messages/create). Neither field contains a raw name or email. With `Stream` enabled, the service collects provider stream events and returns only the final authorized answer.
- The ledger and monthly counters settle together in the original period, including after revocation. Confirmed nonbillable failures release their reservation. Missing final usage after dispatch leaves an `unknown` hold and frees concurrency. Monitor those rows and attempts stuck in `reserved` for more than 15 minutes. Use the trusted `Store.Reconcile` hook with confirmed usage or nil for a confirmed unbilled attempt. Never refund by age alone. This hook has no browser route.

### Local tests

Use Go 1.27 or later with the pinned toolchain in [go.mod](go.mod). Browser inputs use [the standard Go 1.27 JSON decoder](https://go.dev/doc/go1.27) to reject duplicate keys and invalid UTF-8. Run `npm run test:server` at the repository root. Provider tests use synthetic keys and an in-process HTTP transport. No provider registration is needed.

Run `npm run test:integration` for the tagged PostgreSQL and SpiceDB suites, including the shared HTTP fixture, role checks and commit failures. The [service runner](../../scripts/test-services.mjs) initializes its own cluster, applies [schema.sql](internal/models/schema.sql) as the migration owner and exercises the application through a different role subject to forced row-level security. It ignores ambient database and policy credentials. Do not supply a DSN or run migrations by hand. See the [test guide](../../docs/testing.md#real-services) for prerequisites, isolation and race coverage.

## Relay chat

### Run the connected demo

The default Pages build stores chat in the browser. To run the Go service with four persistent local shards, use the following commands from the repository root in PowerShell. The separate build leaves `dist/` unchanged.

```powershell
$env:VITE_RELAY_HOSTED = 'true'
npm.cmd run build -- --outDir ../../test-results/relay-build --base /codename/
Remove-Item Env:VITE_RELAY_HOSTED
go -C apps/api run ./cmd/relay-local -assets ../../test-results/relay-build
```

Open [the local profile selector](http://127.0.0.1:4299/) in two separate browser profiles. Choose a different member in each. Send a chat, attach a sample file, react and open replies. Restart the service with the same data directory and choose the profiles again. The conversations survive a restart. Demo sign-ins expire when the process stops.

`relay-local` only listens on loopback. Its profile buttons issue demo cookies for fictional sessions. Use synthetic data. Keep the data directory (default `apps/api/relay-data.local/`) private, outside published assets. Use `-data` for another directory or `-port` for another loopback port. Never expose this launcher as a sign-in service. The profile switcher in the static app cannot authorize another member on the server.

### Connect a workspace host

For a shared build, set `VITE_RELAY_HOSTED=true` and leave `VITE_RELAY_WORKSPACE` unset. Read the compiled dashboard HTML once. For each registered tenant, call [relay.Dashboard](internal/relay/dashboard.go) with those immutable bytes and the trusted workspace ID. Mount the result on the dashboard GET route for that tenant. The generated HTML contains only a public workspace identifier and uses private, no-store caching. Serve shared assets without any per-tenant content. The [client](../web/src/modules/relay/workspace.ts) rejects missing, duplicate or conflicting bindings. Existing single-workspace builds can still set `VITE_RELAY_WORKSPACE` alone.

This is a public identity check. The server determines access from the verified session and current directory. Mount [the handler](internal/relay/http.go) on the same HTTPS origin as the dashboard.

```go
store, err := relay.Open(privateDirectory, 4)
if err != nil {
    return err
}
defer store.Close() // Keep open for the lifetime of the host.
mux, err := host.New(relay.Config{
    Origin:  workspaceOrigin,
    Store:   store,
    Session: sessions.VerifiedRelaySession,
    Active:  directory.IsActive,
})
if err != nil {
    return err
}
```

Supply a `Session` callback that validates the host's secure, HTTP-only session and returns a `relay.Session` with a stable per-login ID and a verified workspace/member pair. The `Active` callback checks current membership for the sender and recipient. Make both callbacks safe to call repeatedly during a socket lifetime, including after revocation. The query parameters `workspaceId` and `userId` must match the authenticated member. Preserve the original host and origin when proxying HTTPS and WebSocket upgrades. Allow idle time longer than the 25-second heartbeat and 8-second ping timeout. Review the [OWASP WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html) when configuring the proxy.

| Component | Responsibility |
| --- | --- |
| [Session and transport](internal/relay/http.go) | `GET /api/relay/session` returns the verified identity and shard count. The host rechecks access before writes, attachment delivery and socket frames. `GET /api/relay/files/{id}` requires access through a live message or a private copy retained on departure. |
| [Routing](internal/relay/model.go) | A stable hash of the workspace and ordered pair of user IDs routes both directions, replies and changes to one shard. Group creation uses the creator and command IDs to select a shard. The group ID keeps all later writes on that shard. Conversations have independent order. |
| [Durable writes](internal/relay/store.go) | `POST /api/relay/commands` accepts `send`, `create`, `add`, `rename`, `leave`, `remove`, `react`, `read`, `edit` and `delete` with a client-generated retry ID. A single transaction commits the snapshot, attachment bytes, all participant indexes and retry receipt before acknowledgement. Reusing an ID within the same member and shard with a changed payload yields a conflict. The creation sequence stays fixed as later changes advance the delivery cursor. |
| [Fan-out](internal/delivery/hub.go) | After commit, signal every participant’s active sessions. A slow reader has one pending wake-up. Repeated signals combine. Each member has up to eight concurrent listeners on this process. No message content crosses the signal bus. |
| [Catch-up](internal/relay/events.go) | `WSS /api/relay/events` subscribes before replay. It streams current records in batches of up to 64 per shard, then sends `ready`. It rechecks the login on heartbeat, repairs missed signals and supports `after` with a cursor per shard. A newer read or reaction replaces the older snapshot for replay. |
| [Client](../web/src/modules/relay/relayClient.ts) | Display the initial snapshot without alerting for past messages. Apply pushes by version, keep arrival order independent of read receipts, and resume from in-memory cursors with backoff. A fresh page loads all retained chat history. Failed requests never write chat into the demo store. Skill notices and the demo directory still use local data. |

Commands include `id` and `action`. Supply `peer` for every action except `create`. For `send`, supply `message`, attachments or both. Omit `replyTo` to start a thread with a parent message. Set `replyTo` to that parent's ID for every threaded reply. Direct and group conversations both allow one level of replies. The [store](internal/relay/store.go) rejects replies to other replies, deleted messages, group events and messages outside the conversation.

Send `targets` with one message ID and `emoji` for a reaction, or up to 100 received IDs for `read`. For `edit` or `delete`, pass one message ID in `targets`. Only the original sender can change that message. An edit requires new text in `message` and preserves attachments. A deletion clears the text and attachments in the live conversation. The service preserves existing reactions and rejects further reaction changes. Clients use the original ID and ordering information to show reactions and replies under a **Message deleted** placeholder.

For `create`, send `memberIds` with at least two distinct active workspace members other than the caller. The service includes the verified caller, creates a separate group and returns its ID. The first message is an immutable `createdGroup` event. Direct messages and files stay private to the original pair.

For [group changes](internal/relay/groups.go), use the group ID as `peer`. With at least three members, anyone in the group may `add` an active workspace member by `memberId` or `rename` the conversation. For a rename, send a single line in `message` with 1–80 Unicode code points after trimming. Messages include the shared `groupName` when set. Invitees receive the group's earlier messages as read, with access to attachments. The addition appears as read for everyone. Additions, departures and removals never generate alerts or increase unread counts.

With at least four members, anyone in the group can `leave` or `remove` another participant by `memberId`. Three members must remain. If a workspace account becomes inactive, active participants can still send read receipts and use these departure actions.

On departure the service replaces that member’s live stream entries with private, read-only copies marked `left: true` and `read: true`. Previous messages, reactions and files stay as they were at departure. Later updates go only to current members. Rejoining restores live history in place of the private copies. The service stores each file once and releases its bytes when the final copy referencing it disappears.

Uploads send the JSON `command` part first, followed by up to eight `file` parts totaling 20 MiB. The server assigns the sender, timestamps and message IDs.

New groups use `group:<shard>-<uuidv7>` and messages use `rl-<shard>-<uuidv7>`. Existing IDs and retry receipts remain valid. The private storage layout also gets a UUIDv7 on first creation. [resourceid.New](internal/resourceid/id.go) uses [google/uuid](https://pkg.go.dev/github.com/google/uuid#NewV7). An ID can reveal the approximate creation time. Keep it opaque to clients. Use the sequence and cursor for ordering, the verified session for identity and separate random secrets for access.

### Private Relay conversation settings

`PUT /api/relay/threads` uses the same verified session, origin and workspace as chat commands. Send a JSON object with `peer` and `action`. Supported actions are `pin`, `unpin`, `mute`, `unmute`, `read`, `unread`, `readAll` and `delete`. Use an empty peer for `readAll`. Deleting a conversation stores a private `through` cutoff in Unix milliseconds. This filters the member’s Relay view and leaves the shared history and attachments intact. Manual reminders are separate from message receipts. Mute suppresses banners for the member.

The [storage adapter](internal/relay/threads.go) implements `ThreadSettings` and `UpdateThread`. Apply each change atomically within the verified workspace and member. The response and private `threads` socket frames carry a monotonically increasing revision and the current settings. Only the member’s sessions receive a wake-up.

### Storage and rollout

The included [bbolt](https://pkg.go.dev/go.etcd.io/bbolt) adapter uses one durable database per shard and a layout manifest. Keep the shard count and file identities fixed. Back up and restore a consistent set. Changing the count requires an explicit migration. Run one owner per directory. Local files rely on host access controls and volume encryption.

Custom `relay.Storage` implementations must provide `Participants(context.Context, Member, string) ([]string, error)`. Check the workspace and requesting member before returning the group roster. Verify the expected roster again inside the write transaction. Reserve the `group:` prefix for conversation IDs.

For distributed hosting, implement `relay.Storage` with transactional writes and ordered per-member replay, and `delivery.Bus` with workspace-scoped wake-ups across instances. Preserve the commit-before-signal rule and the recovery scan.

Before live use, integrate real sign-in, revocation and the workspace directory, set tenant quotas and request rate limits, scan uploads, define retention for files, chat and retry receipts, page large histories on demand, and exercise backup recovery and failover. This demo has no AWS resources, replication or automatic resharding.

Run `go -C apps/api test -count=1 ./...` and `go -C apps/api vet ./...` for service checks. Run `npm run test:integrations` for the isolated multi-session browser test. It compiles the client and Go host once and gives each case a private loopback service and temporary data directory under `test-results/`.

## Workspace and Agent contracts

The [host handoff](../../docs/agent-architecture.md) describes the versioned skills, request and authorization matrix. [workspace](internal/workspace/access.go) checks the registered origin, verified login and active membership supplied by the host. [agent](internal/agent/contracts.go) defines the service boundary, gateway, metering and audit interfaces. These contracts mount no endpoints. The fixed supplier response and test readers are isolated to tests.

Run `go -C apps/api test -count=1 ./internal/workspace ./internal/agent ./internal/composition` to check the scoped report, grant separation, overlapping tenant IDs and revocation. Use the [workspace model service](#workspace-models) for metered help. Production work still requires the authenticated host, current directory grants, provider qualification and approved data adapters.

## Read-only Agent module previews

[The composition package](internal/composition/guard.go) validates a proposed interface and projects only approved fields. It exposes no HTTP routes and performs no writes. The [browser editor](../web/design-system/README.md) uses fixtures. To introduce real reads behind an authenticated host, follow this sequence.

1. Package [the references directory](../web/design-system/workspace-ui-composer/references/) from the application revision as a read-only `fs.FS`. Use the checked-in `registry.json` and `module.schema.json` together. Build the application with `npm run design:check` to detect mismatched versions. The service compiler rejects external schema lookups.
2. Construct one `composition.New(references, permit)` guard during startup. Fail startup on error. The `Permit` callback checks active workspace membership, current grants and revocation for the supplied principal. Map each named grant to an explicit policy. The registry uses a finer permission vocabulary than the demo role flags.
3. Resolve `composition.Principal` from a verified workspace session on every request. Bound the HTTP body before decoding, apply timeouts and rate limits, then use `agent.Registry.Authorize` before inference and `Approval.ValidateDraft` for the returned proposal. This path calls the report-scoped `guard.Preview` and refreshes permissions at the read and response boundaries. The guard validates the document, derives the required grants and checks all of them before calling `read`. Treat errors as final and keep provider and policy details out of client errors.
4. Route each `Query.Source` through a fixed adapter. Use an authorized host-supplied record or reporting scope and filter rows by workspace, viewer and field access in the storage layer. A metric returns at most one row with a numeric `value`. Other queries return stable string `id` values and the requested fields, subject to `Query.Limit`. Use integral USD cents, ratios from 0 to 1 and RFC 3339 event times. Use null for an unavailable measure. Never construct executable logic or raw queries from a label.
5. Send the normalized specification and projected snapshot only to that viewer. Avoid shared caching of personalized responses. Recheck the same policy when a saved definition is opened. A successful preview grants no authority to persist, publish or run an action.

Run `go -C apps/api test -count=1 ./internal/composition` for the shared fixtures, permission checks, malformed inputs, invalid results and concurrent workspace isolation. Run `go -C apps/api test -run '^$' -bench BenchmarkPreview -benchmem ./internal/composition` for validation and projection cost with in-memory adapters.

## Dashboard shortcuts

The connected dashboard uses the same authenticated session and workspace check as Relay. `GET /api/relay/bindings?workspaceId=…&userId=…` returns the member’s revision and assignments. A new member receives `{"revision":0,"overrides":{}}`. To change settings, send the complete replacement with the current revision as JSON via `PUT` to the same URL. For example, a member can assign notifications and set a hold trigger for search.

```json
{"revision":0,"overrides":{"notifications":"Mod+K","search":"J","modes":{"search":"Hold"}}}
```

A successful write returns 204 and increments the revision. A stale revision returns 409. Reload the latest settings before retrying. Omit cleared actions and their modes. The server rejects unknown actions, physical Control or Meta modifiers, raw event flags, and duplicate bindings. Only the client resolves `Mod` for the current platform. Primary-modifier shortcuts always use the Press trigger.

The built-in store keeps one settings record per workspace member outside the chat stream. Custom Relay storage adapters must implement `Bindings` and `SaveBindings` with an atomic revision check. Static builds keep preferences in local storage and never send them to a connected account.
