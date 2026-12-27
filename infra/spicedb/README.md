# Optional SpiceDB checks

[SpiceDB](https://authzed.com/docs/spicedb/getting-started/discovering-spicedb) can restrict a verified workspace operation further. The default build needs no SpiceDB service, credentials or cloud resources. The [Go adapter](../../apps/api/internal/authz/spicedb.go) uses the standard library. It registers no routes and writes no relationships. The demo runs one read-only, in-memory instance on loopback with synthetic data. It does not provision AWS resources.

## Local checks

For repository validation, run `npm run test:integration` from the root. It verifies the native policy assertions and tests the Go adapter against a disposable loopback SpiceDB instance. Two tests change relationships in private synthetic workspaces. One grants each permission in turn and checks every other operation stays denied. The other revokes a grant during a People read. See the [test guide](../../docs/testing.md#real-services) for PostgreSQL, tool installation and cleanup. The optional read-only lab below exercises the original fixed relationships independently.

### Read-only lab

Run these from the repository root. The first command tests the adapter against an in-process HTTP stub. The second validates [schema.zed](schema.zed) and runs the [demo assertions](demo.yaml) with the [Zed CLI](https://authzed.com/docs/spicedb/modeling/validation-testing-debugging) (tested with v1.2.1).

```sh
go -C apps/api test -count=1 ./internal/authz
zed validate --fail-on-warn infra/spicedb/demo.yaml
```

To also test the real HTTP gateway, use Docker Compose, OpenSSL and curl. The subshell generates a disposable secret and removes the demo after testing. Only port 54823 on IPv4 loopback is published. Leave that port free before starting.

```sh
(
  set -eu
  export SPICEDB_GRPC_PRESHARED_KEY="$(openssl rand -hex 32)"
  docker compose -f infra/spicedb/compose.yaml up -d
  trap 'docker compose -f infra/spicedb/compose.yaml down' EXIT
  curl -fsS --max-time 2 --retry 10 --retry-connrefused --retry-delay 1 http://127.0.0.1:54823/healthz
  SPICEDB_DEMO_TOKEN="$SPICEDB_GRPC_PRESHARED_KEY" \
    go -C apps/api test -count=1 -tags=integration -run '^TestSpiceDBDemo$' ./internal/authz
)
```

With a native SpiceDB v1.58.0 binary, replace the Compose startup and cleanup lines above with the following two commands. This also needs port 54824 on loopback.

```sh
spicedb serve --datastore-engine=memory --datastore-readonly --datastore-bootstrap-files=infra/spicedb/demo.yaml \
  --grpc-addr=127.0.0.1:54824 --http-enabled --http-addr=127.0.0.1:54823 --metrics-enabled=false \
  --telemetry-endpoint= --skip-release-check --log-level=warn &
trap 'kill "$!"' EXIT
```

## Opt in from a trusted Go host

Construct the client once using a server-owned HTTPS origin without a trailing slash and a bearer token from the server's secret store. Fail startup if configuration is invalid. The loopback HTTP exception is only for local tests. Never put a token in a Vite variable, command argument, log or trace.

```go
checker, err := authz.NewSpiceDB(origin, token)
if err != nil {
    return err
}
employeeLookup := checker.Require(directoryLookup, "people.employees.read")
```

Pass the scoped lookup to [People](../../apps/api/internal/people/read.go) for each authenticated request. The host supplies a verified binding and a reader that filters records and fields at the source.

```go
rows, err := people.Read(ctx, binding, employeeLookup, "employees", employeeDirectory)
```

- `Require` runs [workspace.Resolve](../../apps/api/internal/workspace/access.go) before and after the external call. It rejects session changes, missing grants or revocation and exposes only the checked grants. People repeats this process before returning rows. The [People integration test](../../apps/api/internal/authz/people_test.go) exercises revocation during a read.
- Hosts that already have a fresh `workspace.Access` can use `checker.Check(ctx, access, grants...)` and must independently recheck the session and grants after external calls. Select grants from server policy. For a supplier draft, require model use, drafting, Agent data access, supplier access and procurement analytics separately. Retain the [Agent policy](../../docs/agent-architecture.md), eligibility, budgets and source checks. Administration and usage each require permanent admin status and their own grant.
- Each operation sends one [CheckBulkPermissions](https://github.com/authzed/api/blob/main/authzed/api/v1/permission_service.proto) request with [fully consistent reads](https://authzed.com/docs/spicedb/concepts/consistency). Only matching unconditional approvals for every requested permission succeed. Deny on every error, including incomplete answers, caveats, redirects and the two-second timeout. Never retry with the unrestricted directory.
- Encode each opaque ID separately as unpadded base64url. Use the encoded workspace ID for the resource and `encodedWorkspace|encodedUser` for the member. The separator lies outside the encoding alphabet. The adapter rejects combined IDs over 1024 bytes. Encoding preserves identity and provides no confidentiality. The two demo workspaces share the user ID `pat` with different grants.

The fixture is disposable. Before enabling any customer path, implement and verify a trusted membership and relationship writer, revocations, durable storage, private TLS, credential rotation and recovery. Derive both resource and subject from the same verified records. Keep the service disabled if those checks are missing.
