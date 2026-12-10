CREATE TABLE IF NOT EXISTS offline_idempotency (
  queue_id varchar(100) NOT NULL,
  actor_scope varchar(64) NOT NULL,
  method varchar(10) NOT NULL,
  path varchar(255) NOT NULL,
  status_code integer NOT NULL,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_scope, queue_id, method, path)
);
CREATE INDEX IF NOT EXISTS idx_offline_idempotency_created_at ON offline_idempotency (created_at);
