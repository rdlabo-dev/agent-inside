CREATE TABLE IF NOT EXISTS agent_inside_threads (
  user_id text NOT NULL,
  thread_id uuid NOT NULL,
  state text NOT NULL,
  compression jsonb,
  version integer NOT NULL,
  PRIMARY KEY (thread_id)
);

CREATE TABLE IF NOT EXISTS agent_inside_messages (
  thread_id uuid NOT NULL,
  message_id BIGINT NOT NULL,
  role VARCHAR(9) NOT NULL,
  content TEXT NOT NULL,
  added_version integer NOT NULL,
  removed_version integer,
  FOREIGN KEY (thread_id) REFERENCES agent_inside_threads(thread_id),
  PRIMARY KEY (thread_id, message_id)
);

CREATE INDEX IF NOT EXISTS agent_inside_messages_visible
  ON agent_inside_messages (thread_id, removed_version);
