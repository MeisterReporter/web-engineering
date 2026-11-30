-- vehicles can stay in the depot without a line, deleting a line puts its vehicles there
CREATE TABLE vehicles_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    line_id INTEGER REFERENCES lines (id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    cost REAL NOT NULL,
    design TEXT,
    colors TEXT,
    cars INTEGER NOT NULL DEFAULT 1,
    show_logo INTEGER NOT NULL DEFAULT 1
);

INSERT INTO vehicles_new (id, city_id, line_id, type, cost, design, colors, cars, show_logo)
SELECT id, city_id, line_id, type, cost, design, colors, cars, show_logo FROM vehicles;

DROP TABLE vehicles;
ALTER TABLE vehicles_new RENAME TO vehicles;
CREATE INDEX idx_vehicles_city ON vehicles (city_id);
