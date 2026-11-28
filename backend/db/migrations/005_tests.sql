-- Stability tests, solo (defender_id = attacker_id) and PvP
CREATE TABLE tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mode TEXT NOT NULL,
    attacker_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
    defender_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
    seed INTEGER NOT NULL,
    -- the city as it was at the start of the test, JSON
    snapshot TEXT NOT NULL,
    inputs TEXT,
    status TEXT NOT NULL DEFAULT 'running',
    defender_won INTEGER,
    health REAL,
    history TEXT,
    attacker_money REAL NOT NULL DEFAULT 0,
    attacker_rating INTEGER NOT NULL DEFAULT 0,
    defender_money REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    finished_at INTEGER
);

CREATE INDEX idx_tests_attacker ON tests (attacker_id, created_at);
CREATE INDEX idx_tests_defender ON tests (defender_id, status);
