-- random events, quests and news about new technology
CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    city_id INTEGER NOT NULL REFERENCES cities (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    params TEXT NOT NULL DEFAULT '{}',
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    -- {goal, target, deadline, reward, penalty, endsEvent, state}, null for events without quest
    quest TEXT,
    seen INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_events_city ON events (city_id);

-- the last rolled event slot and the last year with news about new technology
ALTER TABLE cities ADD COLUMN event_slot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cities ADD COLUMN tech_year INTEGER NOT NULL DEFAULT 2005;
