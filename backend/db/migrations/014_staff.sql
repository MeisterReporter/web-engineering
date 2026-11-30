-- the people working for a company, hotel staff works at one hotel (place_id)
CREATE TABLE staff (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    name TEXT NOT NULL,
    look TEXT NOT NULL,
    skills TEXT NOT NULL,
    wage REAL NOT NULL,
    place_id INTEGER,
    hired_at INTEGER NOT NULL
);

CREATE INDEX idx_staff_city ON staff (city_id);

-- the job board: a new seed brings new applicants, the hired ones are taken from it
ALTER TABLE cities ADD COLUMN board_seed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cities ADD COLUMN board_taken TEXT NOT NULL DEFAULT '[]';
-- cities from before the staff get people for their vehicles once
ALTER TABLE cities ADD COLUMN staff_ready INTEGER NOT NULL DEFAULT 0;
