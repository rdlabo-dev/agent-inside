CREATE TABLE IF NOT EXISTS inventory_threads (
  owner text NOT NULL,
  id uuid NOT NULL,
  body text NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (owner, id)
);
