CREATE TABLE IF NOT EXISTS inventory_threads (
  owner text NOT NULL,
  id uuid NOT NULL,
  body text NOT NULL,
  active_ids jsonb NOT NULL,
  compression jsonb,
  version integer NOT NULL,
  PRIMARY KEY (owner, id)
);

CREATE TABLE IF NOT EXISTS inventory_messages (
  owner text NOT NULL,
  id uuid NOT NULL,
  message_id BIGINT NOT NULL,
  role VARCHAR(9) NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY (owner, id, message_id)
);
