-- Run once as a migration owner. The host supplies verified workspace and
-- session bindings. The application role must not own tables or bypass RLS.
BEGIN;
CREATE TABLE ai_workspaces (
  workspace_id text PRIMARY KEY,
  origin text NOT NULL UNIQUE,
  revision bigint NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT false,
  default_micro_usd bigint NOT NULL DEFAULT 15000000 CHECK (default_micro_usd >= 0),
  cap_micro_usd bigint NOT NULL DEFAULT 0 CHECK (cap_micro_usd >= 0),
  efforts text[] NOT NULL DEFAULT '{low,medium,high}'
);
CREATE TABLE ai_members (
  workspace_id text NOT NULL REFERENCES ai_workspaces,
  user_id text NOT NULL CHECK (user_id <> ''),
  display_name text NOT NULL,
  role_id text NOT NULL,
  role_name text NOT NULL,
  permanent_admin boolean NOT NULL DEFAULT false,
  grants text[] NOT NULL DEFAULT '{models.workspace.use,agent.docs}',
  is_enabled boolean NOT NULL DEFAULT true,
  paused boolean NOT NULL DEFAULT false,
  allowance_micro_usd bigint CHECK (allowance_micro_usd >= 0),
  top_up_micro_usd bigint NOT NULL DEFAULT 0 CHECK (top_up_micro_usd >= 0),
  top_up_period date,
  PRIMARY KEY (workspace_id,user_id)
);
CREATE TABLE ai_sessions (
  workspace_id text NOT NULL,
  user_id text NOT NULL,
  login_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id,login_hash),
  FOREIGN KEY (workspace_id,user_id) REFERENCES ai_members ON DELETE CASCADE
);
CREATE FUNCTION ai_revoke_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM ai_sessions WHERE workspace_id = NEW.workspace_id AND user_id = NEW.user_id;
  RETURN NEW;
END $$;
CREATE TRIGGER ai_deactivate AFTER UPDATE OF is_enabled ON ai_members
 FOR EACH ROW WHEN (NOT NEW.is_enabled) EXECUTE FUNCTION ai_revoke_sessions();
CREATE TABLE ai_providers (
  workspace_id text NOT NULL REFERENCES ai_workspaces,
  provider text NOT NULL CHECK (provider IN ('openai','anthropic')),
  ciphertext bytea NOT NULL,
  enabled boolean NOT NULL,
  models text[] NOT NULL,
  -- An absent model entry permits eligible roles. An empty array permits none.
  roles jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (workspace_id,provider)
);
-- One row per attempt. Keep past spend after offboarding or credential removal.
-- Prices are nano-USD per token. Aggregate before converting to micro-USD.
CREATE TABLE ai_ledger (
  workspace_id text NOT NULL REFERENCES ai_workspaces,
  user_id text NOT NULL,
  request_id text NOT NULL,
  period date NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  price_version text NOT NULL,
  skill text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  reserved_nano_usd bigint NOT NULL CHECK (reserved_nano_usd >= 0),
  used_nano_usd bigint NOT NULL DEFAULT 0 CHECK (used_nano_usd >= 0),
  input_tokens bigint NOT NULL DEFAULT 0,
  cached_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  outcome text NOT NULL DEFAULT 'reserved' CHECK (outcome IN ('reserved','unknown','settled','released')),
  PRIMARY KEY (workspace_id,user_id,request_id)
);
CREATE INDEX ai_period_spend ON ai_ledger (workspace_id,period,user_id,model);
CREATE INDEX ai_pending ON ai_ledger (workspace_id,started_at) WHERE outcome='reserved';
-- Keep quota checks independent of the number of requests this month.
-- The empty actor is reserved for the workspace total. Update it first
-- so settlement, recovery and reservation acquire locks in the same order.
CREATE TABLE ai_monthly (
  workspace_id text NOT NULL REFERENCES ai_workspaces,
  period date NOT NULL,
  actor text NOT NULL,
  used_nano_usd bigint NOT NULL DEFAULT 0 CHECK (used_nano_usd >= 0),
  reserved_nano_usd bigint NOT NULL DEFAULT 0 CHECK (reserved_nano_usd >= 0),
  PRIMARY KEY(workspace_id,period,actor)
);
CREATE FUNCTION ai_update_totals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE who text;
BEGIN
  FOREACH who IN ARRAY ARRAY['', NEW.user_id] LOOP
    IF TG_OP = 'INSERT' THEN
      INSERT INTO ai_monthly(workspace_id,period,actor,reserved_nano_usd)
        VALUES(NEW.workspace_id,NEW.period,who,NEW.reserved_nano_usd)
      ON CONFLICT(workspace_id,period,actor) DO UPDATE
        SET reserved_nano_usd=ai_monthly.reserved_nano_usd+excluded.reserved_nano_usd;
    ELSE
      UPDATE ai_monthly SET
        reserved_nano_usd=reserved_nano_usd+NEW.reserved_nano_usd-OLD.reserved_nano_usd,
        used_nano_usd=used_nano_usd+NEW.used_nano_usd-OLD.used_nano_usd
      WHERE workspace_id=NEW.workspace_id AND period=NEW.period AND actor=who;
      IF NOT FOUND THEN RAISE EXCEPTION 'Missing monthly usage record'; END IF;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER ai_total AFTER INSERT OR UPDATE ON ai_ledger
 FOR EACH ROW EXECUTE FUNCTION ai_update_totals();
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_workspaces','ai_members','ai_sessions','ai_providers','ai_ledger','ai_monthly'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant ON %I USING (workspace_id=current_setting(''app.workspace'',true)) WITH CHECK (workspace_id=current_setting(''app.workspace'',true))',t);
  END LOOP;
END $$;
COMMIT;
