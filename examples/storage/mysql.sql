CREATE TABLE IF NOT EXISTS agent_inside_threads (
  user_id VARBINARY(128) NOT NULL,
  thread_id VARBINARY(128) NOT NULL,
  state LONGTEXT CHARACTER SET utf8mb4 NOT NULL,
  compression JSON,
  version INT UNSIGNED NOT NULL,
  PRIMARY KEY (thread_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS agent_inside_messages (
  thread_id VARBINARY(128) NOT NULL,
  message_id BIGINT NOT NULL,
  role VARCHAR(9) NOT NULL,
  content TEXT CHARACTER SET utf8mb4 NOT NULL,
  added_version INT UNSIGNED NOT NULL,
  removed_version INT UNSIGNED,
  FOREIGN KEY (thread_id) REFERENCES agent_inside_threads(thread_id),
  KEY agent_inside_messages_visible (thread_id, removed_version),
  PRIMARY KEY (thread_id, message_id)
) ENGINE=InnoDB;
