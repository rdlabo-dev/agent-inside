CREATE TABLE IF NOT EXISTS agent_inside_threads (
  scope text NOT NULL,
  id uuid NOT NULL,
  state text NOT NULL,
  active_ids jsonb NOT NULL,
  compression jsonb,
  version integer NOT NULL,
  PRIMARY KEY (scope, id)
);

CREATE TABLE IF NOT EXISTS agent_inside_messages (
  scope text NOT NULL,
  id uuid NOT NULL,
  message_id BIGINT NOT NULL,
  role VARCHAR(9) NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY (scope, id, message_id)
);
