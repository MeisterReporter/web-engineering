-- research of a company in its lab, ready_at in the future while it still runs
CREATE TABLE research (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    tech TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ready_at INTEGER NOT NULL,
    UNIQUE (user_id, tech)
);

-- tender: from a tender, draft: put together in the lab, lab: released for the own production
ALTER TABLE designs ADD COLUMN kind TEXT NOT NULL DEFAULT 'tender';
-- vehicles built of an own design, every one makes the next cheaper
ALTER TABLE designs ADD COLUMN produced INTEGER NOT NULL DEFAULT 0;
