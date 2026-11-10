-- Invitations can carry roles held for one company, as a JSON list of {entityId, roleCode}; NULL means none. They are
-- checked again when the invitation is accepted, because a role or company may have changed since it was sent.
ALTER TABLE invitations ADD COLUMN company_roles TEXT NULL;
