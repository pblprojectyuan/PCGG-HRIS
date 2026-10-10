CREATE TABLE IF NOT EXISTS domain_outbox (
  id                BIGSERIAL PRIMARY KEY,
  event_id          UUID NOT NULL UNIQUE,
  event_type        VARCHAR(150) NOT NULL,
  event_version     SMALLINT NOT NULL DEFAULT 1 CHECK (event_version > 0),
  aggregate_type    VARCHAR(100) NOT NULL,
  aggregate_id      VARCHAR(100) NOT NULL,
  payload           JSONB NOT NULL,
  occurred_at       TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at      TIMESTAMPTZ,
  delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
  available_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until      TIMESTAMPTZ,
  lock_token        UUID,
  last_error        TEXT
);
CREATE INDEX IF NOT EXISTS idx_domain_outbox_pending
  ON domain_outbox (available_at, id)
  WHERE published_at IS NULL;
