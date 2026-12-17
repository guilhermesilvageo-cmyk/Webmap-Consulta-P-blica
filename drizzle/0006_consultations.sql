CREATE TABLE consultations (
 id TEXT PRIMARY KEY NOT NULL,
 map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 municipality TEXT NOT NULL,
 event_date TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL
);
CREATE INDEX consultations_map ON consultations(map_id);
CREATE TABLE participants (
 id TEXT PRIMARY KEY NOT NULL,
 consultation_id TEXT NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 organization TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL
);
CREATE INDEX participants_consultation ON participants(consultation_id);
ALTER TABLE points ADD COLUMN consultation_id TEXT REFERENCES consultations(id) ON DELETE CASCADE;
ALTER TABLE points ADD COLUMN participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL;
ALTER TABLE points ADD COLUMN updated_at TEXT;
CREATE INDEX points_consultation ON points(consultation_id);
CREATE INDEX points_participant ON points(participant_id);
