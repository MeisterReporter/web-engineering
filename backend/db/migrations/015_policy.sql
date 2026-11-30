-- the company policy: wages, bans and security as JSON
ALTER TABLE cities ADD COLUMN policy TEXT NOT NULL DEFAULT '{}';
-- what the player answered to a newspaper report
ALTER TABLE events ADD COLUMN response TEXT;
