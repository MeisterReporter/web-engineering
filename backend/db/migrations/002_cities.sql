CREATE TABLE cities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    seed INTEGER NOT NULL,
    -- corner heights of the grid as JSON array
    heights TEXT NOT NULL,
    money REAL NOT NULL,
    last_tick INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE objects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    rot INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    -- money spent on building and upgrading, needed for the refund
    spent REAL NOT NULL DEFAULT 0,
    generated INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_objects_city ON objects (city_id);
