-- last build action as JSON, used for undo
ALTER TABLE cities ADD COLUMN last_action TEXT;
