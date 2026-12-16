CREATE TABLE admin_sessions (session_hash TEXT PRIMARY KEY NOT NULL, expires_at INTEGER NOT NULL, password_tag TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE login_attempts (key TEXT PRIMARY KEY NOT NULL, count INTEGER NOT NULL, window_start INTEGER NOT NULL);
