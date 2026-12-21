# Optional provider sign-in

The static demo works without Go, secrets or a provider account. Both authorization buttons open the local demo by default. The optional Go package verifies **the signed-in admin's identity** with a provider. Its only requested scope is `openid`. A verified identity does not authorize inference, transfer a personal subscription to a workspace, or enable billing. The catalog and personal model choices remain demo data.

## Activate on a workspace host

1. Register a website client with [OpenAI](https://developers.openai.com/siwc/website) or [Anthropic](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude). Use the exact HTTPS dashboard origin for that deployment. With `https://workspace.example`, the callback URLs are
   - `https://workspace.example/api/agent/auth/openai/callback`
   - `https://workspace.example/api/agent/auth/anthropic/callback`
2. Mount the handler on the same origin as the dashboard. Use an authenticated workspace session that survives the top-level GET redirect, for example a Secure, HttpOnly, SameSite=Lax cookie. The demo profile switcher cannot provide this session. Require a fresh login or other independent verification before permanently linking any new identity.
3. Load registered clients from server configuration. An empty secret selects a public client. For confidential clients, this handler supports OpenAI `client_secret_basic` and Anthropic `client_secret_post`. Use the registered method and keep secrets in server-side secret storage. OpenAI ID tokens must use RS256 and Claude tokens must use the default ES256. See [Claude's sign-in reference](https://platform.claude.com/docs/en/manage-claude/oauth-apps/sign-in-with-claude-scopes-tokens-and-claims).
4. Implement the two host callbacks below. Only include registered providers in `Clients`. The dashboard still allows one provider per workspace.

```go
// Inside the workspace service, with a context, an HTTP mux and your session store.
handler, err := agentauth.New(ctx, agentauth.Config{
    Origin: "https://workspace.example",
    Clients: map[string]agentauth.Client{
        "openai":    {ID: openAIClientID, Secret: openAIClientSecret},
        "anthropic": {ID: claudeClientID},
    },
    AdminSession: sessions.PermanentAdminSession,
    OnVerified:   sessions.RecordVerifiedIdentity,
})
if err != nil {
    return err
}
mux.Handle(agentauth.Prefix, handler)
```

- `AdminSession(*http.Request) (string, bool)` must check permanent admin access at both start and callback. Return a nonempty, opaque server-side session ID unique to that login, workspace and user. Reject expired, revoked and delegated sessions.
- `OnVerified(context.Context, string, agentauth.Identity) error` receives the session ID and verified provider, issuer, client ID and subject. Check that the session and permission are still valid when recording the identity. Return an error if the operation fails. Keep the identity scoped to this admin. Never grant workspace rights based on a client message or a saved demo selection.

5. Set `VITE_AGENT_SIGN_IN_PROVIDERS=openai,anthropic` for the **dashboard build**. List only the providers mounted above. Omit the variable for the static demo. Never put secrets in a Vite variable. A configured provider's failed sign-in stays failed and cannot fall back to simulated approval.

## Request lifecycle

The button reserves a tab and posts to `/api/agent/auth/{provider}/start`. The handler checks the origin and session and creates a one-use state, PKCE verifier, nonce and separate browser request ID. Only the latest attempt for that session is valid. The callback must reach the same browser session within ten minutes. The server exchanges the code and verifies the signed ID token before calling the host. A same-origin message reports only confirmation, cancellation or failure to the waiting tab. Provider tokens are discarded.

Pending requests are held in memory for a single process. A restart requires a new sign-in. Before scaling to multiple instances, use a shared store with atomic consumption and expiration. Exclude callback queries and provider responses from logs. The host must separately enforce workspace permissions and validate model availability before any future model calls.

## Local tests

Use the toolchain pinned in `server/go.mod` (Go 1.27.5 for this snapshot, minimum language version 1.26.12). Run `go -C server test ./...` and `go -C server vet ./...` from the repository root. Tests use local signing keys and a simulated HTTP transport. No provider registration is needed.

## Relay chat

### Run the connected demo

The default Pages build stores chat in the browser. To run the Go service with four persistent local shards, use the following commands from the repository root in PowerShell. The separate build leaves `dist/` unchanged.

```powershell
$env:VITE_RELAY_WORKSPACE = 'local'
npm.cmd run build -- --outDir test-results/relay-build --base /codename/
Remove-Item Env:VITE_RELAY_WORKSPACE
go -C server run ./cmd/relay-local -assets ../test-results/relay-build
```

Open [the local profile selector](http://127.0.0.1:4299/) in two separate browser profiles. Choose a different member in each. Send a chat, attach a sample file, react and open replies. Restart the service with the same data directory and choose the profiles again. The conversations survive a restart. Demo sign-ins expire when the process stops.

`relay-local` only listens on loopback. Its three buttons issue demo cookies for fictional sessions. Use synthetic data. Keep the data directory (default `server/relay-data.local/`) private, outside published assets. Use `-data` for another directory or `-port` for another loopback port. Never expose this launcher as a sign-in service. The profile switcher in the static app cannot authorize another member on the server.

### Connect a workspace host

Build with `VITE_RELAY_WORKSPACE` set to the host's workspace ID. This is a public identity check. The server determines access from the verified session and current directory. Mount [the handler](relay/http.go) on the same HTTPS origin as the dashboard.

```go
store, err := relay.Open(privateDirectory, 4)
if err != nil {
    return err
}
defer store.Close() // Keep open for the lifetime of the host.
handler, err := relay.New(relay.Config{
    Origin:  workspaceOrigin,
    Store:   store,
    Session: sessions.VerifiedRelaySession,
    Active:  directory.IsActive,
})
if err != nil {
    return err
}
mux.Handle(relay.Prefix, handler)
```

Supply a `Session` callback that validates the host's secure, HTTP-only session and returns a `relay.Session` with a stable per-login ID and a verified workspace/member pair. The `Active` callback checks current membership for the sender and recipient. Make both callbacks safe to call repeatedly during a socket lifetime, including after revocation. The query parameters `workspaceId` and `userId` must match the authenticated member. Preserve the original host and origin when proxying HTTPS and WebSocket upgrades. Allow idle time longer than the 25-second heartbeat and 8-second ping timeout. Review the [OWASP WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html) when configuring the proxy.

| Component | Responsibility |
| --- | --- |
| [Session and transport](relay/http.go) | `GET /api/relay/session` returns the verified identity and shard count. The host rechecks access before writes, attachment delivery and socket frames. `GET /api/relay/files/{id}` only serves a participant. |
| [Routing](relay/model.go) | A stable hash of the workspace and ordered pair of user IDs routes both directions, replies and changes to one shard. A group stays on the original pair’s shard. Conversations have independent order. |
| [Durable writes](relay/store.go) | `POST /api/relay/commands` accepts `send`, `add`, `react`, `read`, `edit` and `delete` with a client-generated retry ID. A single transaction commits the snapshot, attachment bytes, all participant indexes and retry receipt before acknowledgement. Reusing an ID within the same member and shard with a changed payload yields a conflict. The creation sequence stays fixed as later changes advance the delivery cursor. |
| [Fan-out](delivery/hub.go) | After commit, signal every participant’s active sessions. A slow reader has one pending wake-up. Repeated signals combine. Each member has up to eight concurrent listeners on this process. No message content crosses the signal bus. |
| [Catch-up](relay/events.go) | `WSS /api/relay/events` subscribes before replay. It streams current records in batches of up to 64 per shard, then sends `ready`. It rechecks the login on heartbeat, repairs missed signals and supports `after` with a cursor per shard. A newer read or reaction replaces the older snapshot for replay. |
| [Client](../src/shell/relayClient.ts) | Display the initial snapshot without alerting for past messages. Apply pushes by version, keep arrival order independent of read receipts, and resume from in-memory cursors with backoff. A fresh page loads all retained chat history. Failed requests never write chat into the demo store. Skill notices and the demo directory still use local data. |

Commands include `id`, `action` and `peer`. Send `message` and optional `replyTo` for a chat, `targets` with one message ID and `emoji` for a reaction, or up to 100 received IDs for `read`. For `edit` or `delete`, pass one message ID in `targets`. Only the original sender can change that message. An edit requires new text in `message` and preserves attachments. A deletion clears the original text and attachments. The service preserves existing reactions and rejects further reaction changes. Clients use the original ID and ordering information to show reactions and replies under a **Message deleted** placeholder.

For `add`, use the direct recipient or current group ID as `peer` and the new workspace member’s ID as `memberId`. The response `id` is the group ID to use as `peer` for later commands. [Membership changes](relay/groups.go) atomically move the chat history, including replies and access to attached files, into the shared conversation. The invitee receives earlier messages as read and one unread membership event. Read receipts are per participant. New direct chats with the original recipient are separate. Skill updates stay outside the group. All participants must be active for writes other than read receipts.

Uploads send the JSON `command` part first, followed by up to eight `file` parts totaling 20 MiB. The server assigns the sender, timestamps and message IDs.

### Private Relay conversation settings

`PUT /api/relay/threads` uses the same verified session, origin and workspace as chat commands. Send a JSON object with `peer` and `action`. Supported actions are `pin`, `unpin`, `mute`, `unmute`, `read`, `unread`, `readAll` and `delete`. Use an empty peer for `readAll`. Deleting a conversation stores a private `through` cutoff in Unix milliseconds. This filters the member’s Relay view and leaves the shared history and attachments intact. Manual reminders are separate from message receipts. Mute suppresses banners for the member.

The [storage adapter](relay/threads.go) implements `ThreadSettings` and `UpdateThread`. Apply each change atomically within the verified workspace and member. The response and private `threads` socket frames carry a monotonically increasing revision and the current settings. Only the member’s sessions receive a wake-up.

### Storage and rollout

The included [bbolt](https://pkg.go.dev/go.etcd.io/bbolt) adapter uses one durable database per shard and a layout manifest. Keep the shard count and file identities fixed. Back up and restore a consistent set. Changing the count requires an explicit migration. Run one owner per directory. Local files rely on host access controls and volume encryption.

Custom `relay.Storage` implementations must provide `Participants(context.Context, Member, string) ([]string, error)`. Check the workspace and requesting member before returning the group roster. Verify the expected roster again inside the write transaction. Reserve the `group:` prefix for conversation IDs.

For distributed hosting, implement `relay.Storage` with transactional writes and ordered per-member replay, and `delivery.Bus` with workspace-scoped wake-ups across instances. Preserve the commit-before-signal rule and the recovery scan.

Before live use, integrate real sign-in, revocation and the workspace directory, set tenant quotas and request rate limits, scan uploads, define retention for files, chat and retry receipts, page large histories on demand, and exercise backup recovery and failover. This demo has no AWS resources, replication or automatic resharding.

Run `go -C server test -count=1 ./...` and `go -C server vet ./...` for service checks. Run `npm run test:browser -- --config playwright.relay.config.ts` for the isolated two-session browser test. It builds the client separately and uses a new directory under `test-results/`.

## Workspace and Agent contracts

The [host handoff](../docs/agent-architecture.md) describes the versioned skills, request and authorization matrix. [workspace](workspace/access.go) checks the registered origin, verified login and active membership supplied by the host. [agent](agent/contracts.go) defines the service boundary, gateway, metering and audit interfaces. These contracts mount no endpoints. The fixed supplier response and test readers are isolated to tests.

Run `go -C server test -count=1 ./workspace ./agent ./composition` to check the scoped report, grant separation, overlapping tenant IDs and revocation. Production work still requires trusted session and directory adapters, quota reservations, a provider gateway and transactional storage.

## Read-only Agent module previews

[The composition package](composition/guard.go) validates a proposed interface and projects only approved fields. It exposes no HTTP routes and performs no writes. The [browser editor](../design-system/README.md) uses fixtures. To introduce real reads behind an authenticated host, follow this sequence.

1. Package [the references directory](../design-system/workspace-ui-composer/references/) from the application revision as a read-only `fs.FS`. Use the checked-in `registry.json` and `module.schema.json` together. Build the application with `npm run design:check` to detect mismatched versions. The service compiler rejects external schema lookups.
2. Construct one `composition.New(references, permit)` guard during startup. Fail startup on error. The `Permit` callback checks active workspace membership, current grants and revocation for the supplied principal. Map each named grant to an explicit policy. The registry uses a finer permission vocabulary than the demo role flags.
3. Resolve `composition.Principal` from a verified workspace session on every request. Bound the HTTP body before decoding, apply timeouts and rate limits, then use `agent.Registry.Authorize` before inference and `Approval.ValidateDraft` for the returned proposal. This path calls the report-scoped `guard.Preview` and refreshes permissions at the read and response boundaries. The guard validates the document, derives the required grants and checks all of them before calling `read`. Treat errors as final and keep provider and policy details out of client errors.
4. Route each `Query.Source` through a fixed adapter. Use an authorized host-supplied record or reporting scope and filter rows by workspace, viewer and field access in the storage layer. A metric returns at most one row with a numeric `value`. Other queries return stable string `id` values and the requested fields, subject to `Query.Limit`. Use integral USD cents, ratios from 0 to 1 and RFC 3339 event times. Use null for an unavailable measure. Never construct executable logic or raw queries from a label.
5. Send the normalized specification and projected snapshot only to that viewer. Avoid shared caching of personalized responses. Recheck the same policy when a saved definition is opened. A successful preview grants no authority to persist, publish or run an action.

Run `go -C server test -count=1 ./composition` for the shared fixtures, permission checks, malformed inputs, invalid results and concurrent workspace isolation. Run `go -C server test -run '^$' -bench BenchmarkPreview -benchmem ./composition` for validation and projection cost with in-memory adapters.

## Dashboard shortcuts

The connected dashboard uses the same authenticated session and workspace check as Relay. `GET /api/relay/bindings?workspaceId=…&userId=…` returns the member’s revision and assignments. A new member receives `{"revision":0,"overrides":{}}`. To change settings, send the complete replacement with the current revision as JSON via `PUT` to the same URL. For example, a member can assign notifications and set a hold trigger for search.

```json
{"revision":0,"overrides":{"notifications":"Mod+K","search":"J","modes":{"search":"Hold"}}}
```

A successful write returns 204 and increments the revision. A stale revision returns 409. Reload the latest settings before retrying. Omit cleared actions and their modes. The server rejects unknown actions, physical Control or Meta modifiers, raw event flags, and duplicate bindings. Only the client resolves `Mod` for the current platform. Primary-modifier shortcuts always use the Press trigger.

The built-in store keeps one settings record per workspace member outside the chat stream. Custom Relay storage adapters must implement `Bindings` and `SaveBindings` with an atomic revision check. Static builds keep preferences in local storage and never send them to a connected account.
