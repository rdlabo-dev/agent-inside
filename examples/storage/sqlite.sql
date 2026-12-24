CREATE TABLE IF NOT EXISTS agent_inside_threads (
  id TEXT NOT NULL PRIMARY KEY,
  body TEXT,
  owner VARCHAR(36),
  expires BIGINT NOT NULL DEFAULT 0
);
