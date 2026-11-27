CREATE TABLE lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    -- ids of the stop objects in driving order, JSON array
    stops TEXT NOT NULL
);

CREATE TABLE vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    line_id INTEGER NOT NULL REFERENCES lines (id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    cost REAL NOT NULL
);

CREATE INDEX idx_lines_city ON lines (city_id);
CREATE INDEX idx_vehicles_city ON vehicles (city_id);
