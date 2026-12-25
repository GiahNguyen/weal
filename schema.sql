-- One budget per signed-in account, stored as a single JSON document.
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,          -- "google:<account id>"
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One row per signed-in browser. Only a hash of the cookie is kept.
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  email TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
