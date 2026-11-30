-- rivers and lakes of the field as JSON array (0/1 per cell), null for cities from before
ALTER TABLE cities ADD COLUMN water TEXT;
