# Production MVP readiness

Read the [module and tenant boundaries](architecture.md) alongside this checklist. The Go host, isolated test database and optional SpiceDB checks are available for development. Production identity and relationship provisioning remain open.

**Engineering can start on the Go workspace host. Customer data and live provider access should stay off.** The web app is a working demo with a shared design system. The first production milestone should be a real purchase request and an independent approval within one authenticated workspace. Defer finance integrations and Agent publishing until that path is reliable.

## What can be reused

| Area | Current evidence | Work before a private pilot |
| --- | --- | --- |
| UI | [Versioned tokens, components, previews and test matrix](../apps/web/design-system/README.md) with density, themes, input modes and compact layouts. | Check managed tablets and phones, native keyboards, keyboard-only paths and assistive technology. Confirm the device and language mix with the first plant. |
| Identity | The [workspace contract](../apps/api/internal/workspace/access.go) checks the host, session and membership records supplied by a directory. [Sign in](../apps/web/src/site/main.tsx) still selects a demo admin locally. | Create a workspace host with real login, membership, session renewal, logout and revocation. Exclude profile switching and all fixtures from its build. |
| Authorization | The [access model](../apps/web/src/core/access.ts) and [command tests](../tests/workflow.test.mjs) describe role limits, personal grants, expiring delegation and independent approvals. | Enforce current permissions, membership and record ownership on every server read and write. Treat UI conditions as display logic. Test unauthorized requests directly at the service. |
| Procurement and finance | [Commands](../apps/web/src/core/types.ts) and [workflow rules](../apps/web/src/core/workflow.ts) are testable. The [repository](../apps/web/src/core/repository.ts) serializes changes within one browser origin. The financial snapshot is illustrative. | Add a transactional system of record, migrations, server clocks, audit events and filtered queries. Never return a full demo snapshot to a member. Do not use the reporting fixtures for real balances. |
| Relay | [Go chat](../apps/api/internal/relay) has ordered writes, idempotency receipts, participant-scoped files and WebSocket replay. The [local launcher](../apps/api/cmd/relay-local) supplies test identities. | Supply real session and directory callbacks. Set attachment, retention and rate limits, scan uploads and prove restore. One bbolt directory has one writer. Add shared delivery and storage before scaling horizontally. |
| Agent | The [workspace model service](../apps/api/README.md#workspace-models) encrypts provider keys, checks grants and role restrictions, reserves monthly spend in PostgreSQL and meters text help. The static demo has no inference. | Connect the verified host, scope the documentation index, review operator recovery, check current rates and qualify each allowed route with synthetic data under the [Agent release checks](agent-architecture.md#acceptance-checks-and-next-steps). |
| Generated UI | A [registry and schema](../apps/web/design-system/workspace-ui-composer/references/) constrain the preview to registered read-only components. The [Go guard](../apps/api/internal/composition) checks the entire proposal before reading. Offline supplier tests exercise two tenant scopes, projection and mid-request revocation. | Map the registry's data permissions to the workspace policy. Implement scoped adapters and an authenticated preview route. Require separate approval, versioning and rollback before publication. No publication path is enabled. |
| Public site | Updates and contact validate locally. [Public endpoint flags](../README.md#product-updates-and-contact-forms) are optional. | Add consent, abuse protection, server-side validation, retention and deletion policies to the collection service before accepting real contact details. |

The [Agent implementation handoff](agent-architecture.md) defines the v1 request, access matrix, model routing, data boundary and release checks. Keep the shared service independent from provider identity sign-in.

## First backend increment

1. **Authenticate the workspace.** Route a registered customer hostname to a known workspace. Bind the verified issuer and subject to an active member. Use an opaque, expiring server session and a host-only Secure, HttpOnly cookie. Protect changes against cross-site requests, rotate sessions at identity or privilege changes and invalidate them on logout. Verify that switching hostnames, removing a member or reusing an old session cannot carry access across workspaces. Follow [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [OAuth security guidance](https://www.rfc-editor.org/rfc/rfc9700.html).
2. **Authorize each operation.** Use the same workspace/member resolver in the API, background tasks and socket subscriptions. Deny by default. Include role ceilings, explicit grants, expiry, ownership, the requested action and record scope. Include workspace identity in keys, relationships, indexes, caches and event routing. Distinguish permanent administration from delegated privileges. Require negative tests for cross-workspace IDs, expired grants and role changes during an open session. See [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
3. **Persist one complete workflow.** Start with a relational transaction for the quote terms, purchase, decision, audit trail and notification outbox. The server resolves the quote, validates quantity and price in integer cents, enforces legal transitions and prevents self-approval. Serialize competing decisions by version. Scope retry keys to the actor and workspace, reject a different payload using the same key and return the original result on retry. Commit before notifying anyone. No external supplier or lender action is needed for this pilot.
4. **Replace the browser adapter.** Preserve the command and subscription seams. Derive the actor on the server. Start with a scoped session bootstrap, paginated orders and a versioned decision command. Return only fields the viewer can see. Maintain draft input on retriable errors and refetch on conflict. Key any client cache by authenticated workspace and member and purge sensitive state on logout, including chat drafts and attachment previews on shared machines.
5. **Exercise the release.** Run two tenants with overlapping record IDs. Prove one outcome for concurrent approvals, safe retries after response loss, access removal during a session, and recovery after a failed deployment. Review logs for leakage, test backups and restores, set latency and error alerts and record who can roll back. Use [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) to track the controls and remaining gaps.

### Pilot acceptance checks

These are proposed service contracts for the first implementation. The browser currently executes [demo commands](../apps/web/src/core/types.ts) in local storage. No production routes are registered.

| Operation | What the server should own | Test before enabling |
| --- | --- | --- |
| Session bootstrap | Return the verified member, workspace branding, saved density and effective capabilities. Feed current server time and delegation expiry into the UI. | A removed member loses access on the next request and on an existing socket. Two workspaces with the same member ID do not share results. |
| List and view purchases | Use a workspace-scoped, paginated read with an explicit record policy and allowed fields. Derive timeline visibility from access to its purchase. | An out-of-scope record is absent from results, counts, search, history and exports. |
| Submit a request | Accept a quote reference, quantity in the quote's unit and note. Resolve supplier, terms, currency, unit price and requester on the server. Enforce `request`. | Reject an expired quote, invalid quantity and foreign quote ID. A retried submission produces one pending request and one review event. |
| Decide a request | Accept a decision, expected revision and optional note. Verify `finance`, `review` and independent reviewer identity. Require a reason for decline. | A requester with admin rights cannot self-approve. Two concurrent reviewers produce one decision. A failed commit sends no notification. |
| Read a generated dashboard | Map `purchases.read`, `suppliers.read` and `procurement.analytics.read` to explicit server policies. Check the authorized record or reporting range again in the adapter. | A user with purchasing rights but no analytics grant cannot infer supplier totals through a generated metric, a filtered table or a cached preview. |

The read policies are a product decision to settle with the pilot workspace. The demo’s action grants alone do not define which records or financial totals each person may see. Keep unmapped reads denied.

## Integration gates

- Keep demo and production builds separate. No client flag or browser storage value is a credential. Keep tokens, OAuth client secrets and encryption keys on the host. Use [the server wiring guide](../apps/api/README.md) for handler contracts and callbacks.
- Enable chat with a verified session. Test replay after a disconnect and immediate access loss on offboarding. Run the cross-instance bus and durable storage tests before adding another writer.
- Give the Agent the intersection of registered sources and current grants. Keep the browser editor limited to fixtures. Treat generated documents as untrusted data and check access again for every reader. Publishing, model execution and financial commands require independent server decisions.

## Verification

See the [validation report](validation.md) for browser, design, performance, dependency and Go checks. These results cover local implementations and simulations. No deployment, production login, cloud database, live model or customer data was used.
