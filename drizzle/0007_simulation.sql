ALTER TABLE participants ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0;
CREATE INDEX participants_test ON participants(is_test);
ALTER TABLE consultations ADD COLUMN allow_anonymous INTEGER NOT NULL DEFAULT 1;
