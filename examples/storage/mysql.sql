CREATE TABLE IF NOT EXISTS agent_inside_threads (
  scope VARBINARY(128) NOT NULL,
  id VARBINARY(128) NOT NULL,
  state LONGTEXT CHARACTER SET utf8mb4 NOT NULL,
  active_ids JSON NOT NULL,
  compression JSON,
  version INT UNSIGNED NOT NULL,
  PRIMARY KEY (scope, id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS agent_inside_messages (
  scope VARBINARY(128) NOT NULL,
  id VARBINARY(128) NOT NULL,
  message_id BIGINT NOT NULL,
  role VARCHAR(9) NOT NULL,
  content TEXT CHARACTER SET utf8mb4 NOT NULL,
  PRIMARY KEY (scope, id, message_id)
) ENGINE=InnoDB;
