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

With Go 1.25 or later, run `go -C server test ./...` and `go -C server vet ./...` from the repository root. Tests use local signing keys and a simulated HTTP transport. No provider registration is needed.
