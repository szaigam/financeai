-- Whether figures read from uploaded statements wait for a second person before they post. Off by default: a practice that
-- uploads a client's own statements usually has no second reviewer, and the figures are the client's, not new entries.
-- Every other journal keeps maker-checker regardless.

ALTER TABLE organisation_settings ADD COLUMN upload_approval_required TINYINT(1) NOT NULL DEFAULT 0;
