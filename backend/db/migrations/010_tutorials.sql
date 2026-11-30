-- tutorials the player has seen, JSON array of keys
ALTER TABLE users ADD COLUMN tutorials TEXT NOT NULL DEFAULT '[]';
