-- vehicles that are ordered and paid when they arrive
CREATE TABLE orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    -- the line gets the vehicle, without it (or when the line is gone) it goes to the depot
    line_id INTEGER,
    design TEXT NOT NULL,
    type TEXT NOT NULL,
    cars INTEGER NOT NULL DEFAULT 1,
    colors TEXT,
    show_logo INTEGER NOT NULL DEFAULT 1,
    price INTEGER NOT NULL,
    -- the company whose lab builds it (null for the manufacturers) and what building it costs there
    maker_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
    cost INTEGER NOT NULL DEFAULT 0,
    ordered_at INTEGER NOT NULL,
    ready_at INTEGER NOT NULL
);

CREATE INDEX idx_orders_city ON orders (city_id);
CREATE INDEX idx_orders_ready ON orders (ready_at);
CREATE INDEX idx_orders_maker ON orders (maker_id);

-- own designs offered to the other companies, null when not offered
ALTER TABLE designs ADD COLUMN market_price INTEGER;
