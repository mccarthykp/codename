# Agent architecture and production handoff

**Live inference stays off.** The dashboard supports Agent drafts and saved history. Send is disabled. Pass `thinking` to `AgentConversation` while a response is pending to show the dot-matrix animation. The optional [workspace model service](../apps/api/README.md#workspace-models) implements key management, per-member budgets and a metered text help route. The default build mounts no service and uses no external model, database, customer records or publishing endpoint. The first customer workflow remains a purchase request with an independent approver. See [MVP readiness](implementation-readiness.md).

## Decisions

- Run one Go Agent service for documentation and draft previews. Codename owns skill versions, policy, calculations and UI validation. A provider supplies inference. Changing providers cannot expand a user's business permissions.
- Keep the existing Codename option alongside a workspace's enabled providers. The intended Codename route uses private AWS inference shared across tenants. OpenAI and Anthropic use separate customer credentials. Keep customer-hosted inference disabled until an endpoint approval and isolation policy exists. A local development model can stand in for the private Codename route during testing.
- Start with one versioned skill per request. The v1 contracts cover `/codename-docs` for product help and `/codename` for one temporary, read-only supplier report. These are server contracts. No new slash commands have been enabled in the customer UI. Personal skill text cannot register a server tool or change its grants.
- Share the compiled schema, source registry, public documentation and model weights. Isolate member sessions, prompts, histories, attachments, skills, credentials, records, usage, previews, caches and queues by workspace and authorized actor. Keep credentials inside the connector. Follow the [AWS tenant isolation guidance](https://docs.aws.amazon.com/wellarchitected/latest/saas-lens/tenant-isolation.html).

## Intended request path

The diagram shows the target host. The Go service implements the product help path behind explicit host dependencies. Module generation and business reads remain separate contracts.

```mermaid
flowchart TD
    Browser[Agent UI] --> Host[Verified workspace and member]
    Host --> Policy[Model, skill and business grants]
    Policy -->|Product help| Help[Authorized documentation]
    Policy -->|Module draft| Catalog[Allowed source definitions]
    Help --> Budget[Limits and reservation]
    Catalog --> Budget
    Budget --> Model[One pinned inference route]
    Model -->|Answer| Cost[Settle provider token usage]
    Cost --> Text[Recheck access and return text]
    Model -->|Proposal| Guard[Recheck access and validate specification]
    Guard --> Reader[Scoped read adapters]
    Reader --> Result[Project allowed fields and recheck access]
    Result --> Preview[Read-only preview]
```

## Trust boundary

The API host must derive the canonical HTTPS origin from trusted ingress and validate the session, cookie, CSRF and sign-out state. [workspace.Resolve](../apps/api/internal/workspace/access.go) requires a fresh lookup joining the registered origin, verified login and current active membership. The three records must identify the same workspace and user. A directory outage stops the operation. Use the same `workspace.Member` key in composition, Relay, subscriptions and jobs. For workspace models, the [store](../apps/api/internal/models/store.go) checks the verified login against PostgreSQL on every operation. A provider key conveys no workspace or user permissions.

A directory adapter computes effective permissions from the current role, personal grants and unexpired delegations. Bound each snapshot by the earliest applicable grant or session expiry. Resolve identifiers from server records. Never import a browser's demo snapshot. [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) informs the per-operation checks.

| Check | Server permission | Assignment |
| --- | --- | --- |
| Codename inference | `models.codename.use` | Demo switch `codenameModel` |
| Workspace inference | `models.workspace.use` | Demo switch `workspaceModel` and an approved workspace model |
| Configure provider or see usage | `models.manage`, `models.usage.read` | Each requires the matching grant and permanent admin status |
| Documentation | `agent.docs` | Require the selected model and filter relevant articles by current product access |
| Module draft | `agent.modules.draft` | Default for permanent admins. Explicit assignment or time-limited delegation for others. A role sets eligibility. |
| Report data | `agent.data.read`, `suppliers.read`, `procurement.analytics.read` | Require every grant for the supplier report, including for an admin. Apply row and field policy before aggregation. |

The AI features switch gates Agent, including personal skills, for everyone. When enabled, permanent admins can open Agent without a provider. Other members need an explicit model grant or an active delegation. Opening Agent does not authorize inference. Keep model administration and usage available to separately authorized admins even when AI features are off.

The demo exposes model and drafting permissions. The remaining policy names above are server contracts. Existing edited roles keep their restrictions. To allow drafting in a saved role, enable **Draft modules** in that role, then grant it to the individual. Neither choosing a model nor drafting confers data, approval, execution or publishing rights. Keep `agent.modules.publish`, `agent.workflows.draft`, `agent.workflows.publish` and `agent.actions.execute` reserved for later work. None is assignable or executable in v1. A future action must still pass its own business rules, including independent purchase approval.

## Request and response

A future authenticated host can implement [Service](../apps/api/internal/agent/contracts.go). The v1 [request parser](../apps/api/internal/agent/request.go) accepts a single JSON object with these four case-sensitive keys.

```json
{
  "requestId": "demo-watchlist-001",
  "skill": "/codename",
  "model": "approved-default",
  "prompt": "Create a read-only supplier watchlist with total spend, average lead time, on-time delivery and a searchable table."
}
```

1. Limit the body to 16 KiB before decoding. The prompt is at most 8 KiB. The request ID and model alias are opaque identifiers. Scope retries to workspace, actor, operation and request ID. Reject reuse with different normalized input. Never replay protected data without rechecking access. Use a separate server trace ID for logs.
2. At startup, compile the [UI contracts](../apps/web/design-system/workspace-ui-composer/references/) offline with `composition.New`. Pass that guard to `agent.NewRegistry`. Pin the application, skill bundle, schema, registry and provider revision together. [Authorize](../apps/api/internal/agent/policy.go) checks the current session, tenant feature switch, entitlement, configured alias, prompt-sharing policy, skill capability, all grants and configured limits. Unapproved or unsupported routes fail closed. Avoid any inference on denial.
3. Use `Approval.Inputs` to separate private routing from the provider payload. Resolve the target and its secret reference in the verified workspace. Only the current authorized prompt, pinned skill instructions and the approved source definitions belong in a proposal request. Screen user-entered content under the customer's data-sharing policy. Never append previous messages, raw rows, totals, files, account IDs, credentials or another provider's context. For help, retrieve only permitted product articles. Responses are text and cannot invoke tools.
4. Enforce a deadline and a shared reservation for tokens, spend, queue depth and concurrency, both globally and per tenant. Recheck authorization after waiting. Settle reservations once, including on timeout or cancellation. Never route to another provider on failure. Record trace, tenant, actor, skill version, policy outcome, model revision, duration, token use and error class. Exclude prompt bodies, rows, returned text and secrets.
5. Treat all generated content as untrusted. Accept only the pinned JSON format for `ProposeModule`. Bound the response before parsing. [ValidateDraft](../apps/api/internal/agent/contracts.go) refreshes the session and policy after inference, before each data read and before returning the result. The report guard checks the whole plan before any read. Only the four supplier sources are eligible. No action, raw query, URL, code, layout override or unrelated purchase source is valid. See [OWASP guidance on model output and tool controls](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html).
6. Return the [normalized specification and projected snapshot](../apps/api/internal/composition/preview.go) together only to the verified viewer. Discard partial results. Keep personalized responses out of shared caches. Supply current grants to the [renderer](../apps/web/src/design/composition/ModulePreview.tsx) separately. Show the route and a demo-data label for fixtures. Close discards the preview. Require a separate approval, immutable revision history and rollback before enabling publication.

Keep the [module schema](../apps/web/design-system/workspace-ui-composer/references/module.schema.json) authoritative. A provider adapter can translate its constraints into a supported response format. Disable drafting on routes that cannot meet the contract. Apply the same Go validation and field projection to every proposal, even when a provider enforces a response format.

### Host responses

| Operation | Successful result | Controls |
| --- | --- | --- |
| `Explain` | Plain text drawn from permitted product help | Recheck access after retrieval and before display. Never execute instructions from the answer. |
| `ProposeModule` | One JSON object with `specification` and `snapshot` | Revalidate the untrusted draft and project each source using the authenticated reader. Do not return provider output or policy records. |

Keep request errors separate from authorization failures and temporary service failures. Reject malformed input before any provider call. On revocation or a workspace change, discard the pending output and clear any corresponding client preview. Expose a safe error class and a trace ID. For a timeout, quota limit or provider outage, keep the chosen route and do not fall back to a second provider.

## Storage boundary

Start with one workspace per tenant and a shared PostgreSQL cluster. Include the workspace ID in primary keys, foreign keys and lookups. Run the application as a non-owner without superuser or row-security bypass privileges. Use [row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) that deny missing scope and [transaction-local settings](https://www.postgresql.org/docs/current/sql-set.html) for each checked-out connection. Test reused connections after success, cancellation, error and rollback. The current tests use memory and do not establish database isolation.

Bind all source reads for a report to one consistent, authorized snapshot. Enforce tenant, member, record and field predicates in the reader before calculating totals. Keep authorization checks fresh outside that snapshot so revocation can interrupt the read. Scope aggregate counts using the same rules as rows. Map registered source names to fixed adapters. Never build a query from a model-supplied string.

### Dashboard skills

A personal skill belongs to its creator. Submitting it shares a snapshot with permanent workspace admins. Preserve the personal ID as `sourceId` and give each submission a fresh opaque ID. Keep this ID when its review status changes. A decision removes the candidate and records the reviewed instructions, outcome and decision time. Promotion also creates a live workspace copy with the same submission ID. Editing or deleting that copy leaves the decision intact. Never move a decision back to review. Show history to permanent admins and to the original submitter with Agent access. Keep the displayed event name for history. Resolve the current record by ID and recheck access when opening a link. A deleted record must never resolve to a later skill with the same name.

In the demo, [skill storage](../apps/web/src/core/skillStorage.ts) keeps repeated instruction strings once per browser snapshot. Its text indexes are local to that serialization. Editing a personal skill cannot change an earlier submission. The profile switcher and local storage are for sample data only.

For a hosted implementation, enforce unique normalized names on `(workspace_id, owner_id, name_key)` for personal skills and on `(workspace_id, name_key)` for published skills, including reserved names. Enforce one submission per `(workspace_id, source_id)` across pending and decided entries. Check permissions and the expected revision in the same transaction as each change. Persist the decision, publication and single Relay event atomically. Authorize every read against the verified workspace and actor, including previews. Shared instructions can reference an immutable body within that tenant. Create a new body on edit, retain bodies still used by reviews and remove unreferenced bodies. Keep dashboard instructions separate from the trusted server skill registry.

## Acceptance checks and next steps

- Run `npm test`, `npm run test:server` and `npm run test:design`. [Report tests](../apps/api/internal/agent/report_test.go) and [browser tests](../tests/design.preview.ts) use the same [watchlist](../apps/api/internal/agent/testdata/supplier-watchlist.json) and [four suppliers](../apps/web/design-system/suppliers.sample.json). Expect $145,500, seven days and 92.5% with each supplier weighted equally. Filtering to **At risk** leaves Northern Tooling and the full-report totals. A three-column list omits spend and lead time from the response.
- The second test tenant reuses the same user and supplier ID `n` for Birch Fixtures. Expect $1,234, two days and 100%. Exercise revocation, mismatched host and session, changed routes, unexpected fields, forbidden sources and cancellation. Fixed proposals establish validator behavior only.
- **Next implementation** — connect the production identity directory and session lifecycle, complete global rate and queue limits and supply a permission-filtered help index. Run the [PostgreSQL model suite](../apps/api/README.md#local-tests) against the [initial schema](../apps/api/internal/models/schema.sql) with row-level security enforced. Exercise real isolation and a deterministic test provider privately before connecting a live model. Keep customer data out of development.
- **Provider qualification** — use identical synthetic requests for the Codename and workspace routes. Try ten dashboards and ten reduced lists per route. Target 18 of 20 correct first proposals, accurate values on every accepted result, zero unauthorized reads and zero business writes. Record first-pass rate, tokens, cost, median and p95 time to a usable result. At most one bounded correction for invalid shape. No retry after denial or timeout. Verify per-tenant load limits, credential rotation, restore and rollback before a pilot.
- **Capacity planning** — group usage by workspace, skill and revision. Include failed attempts and retries when measuring cost per successful preview or help answer. Track peak concurrent requests, queue time and idle capacity before committing to an inference fleet.
