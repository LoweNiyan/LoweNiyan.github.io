CREATE TABLE IF NOT EXISTS auth_sessions (
  digest TEXT PRIMARY KEY NOT NULL,
  created INTEGER NOT NULL,
  active INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_expiry ON auth_sessions(expires);

CREATE TABLE IF NOT EXISTS auth_login_attempts (
  bucket TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_updated ON auth_login_attempts(updated);

CREATE TABLE IF NOT EXISTS auth_totp_usage (
  step INTEGER PRIMARY KEY,
  claim TEXT NOT NULL
);
