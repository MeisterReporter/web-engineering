-- how much the politicians of a city like the company, it fades from updated_at on
CREATE TABLE politicians (
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    idx INTEGER NOT NULL,
    favor REAL NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (city_id, idx)
);
