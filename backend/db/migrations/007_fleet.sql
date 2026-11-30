-- vehicles are built from a design now (catalog or tender), with colors and number of cars
ALTER TABLE vehicles ADD COLUMN design TEXT;
ALTER TABLE vehicles ADD COLUMN colors TEXT;
ALTER TABLE vehicles ADD COLUMN cars INTEGER NOT NULL DEFAULT 1;
ALTER TABLE vehicles ADD COLUMN show_logo INTEGER NOT NULL DEFAULT 1;
UPDATE vehicles SET design = CASE type WHEN 'bus' THEN 'catalog:citara' WHEN 'train' THEN 'catalog:desira' ELSE 'catalog:e197' END;
UPDATE vehicles SET cars = 2 WHERE type = 'train';

-- timetable as JSON, null means the default timetable
ALTER TABLE lines ADD COLUMN timetable TEXT;
ALTER TABLE lines ADD COLUMN price REAL;

ALTER TABLE users ADD COLUMN company TEXT;
-- 16 x 16 pixels, one hex digit per pixel (color index) or '.' for transparent
ALTER TABLE users ADD COLUMN logo TEXT;

ALTER TABLE tests ADD COLUMN start_minute INTEGER NOT NULL DEFAULT 480;

-- vehicle designs from accepted tenders
CREATE TABLE designs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE tenders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    wishes TEXT NOT NULL,
    seed INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    ready_at INTEGER NOT NULL,
    -- index of the accepted offer
    accepted INTEGER
);

CREATE INDEX idx_designs_user ON designs (user_id);
CREATE INDEX idx_tenders_user ON tenders (user_id);
