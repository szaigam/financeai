-- An organisation erasure request was marked EXECUTED although carrying it out only suspends the organisation: no
-- data is deleted. The status now says what happens. Companies are erased with the company deletion engine.
UPDATE tenant_deletion_requests SET status = 'APPROVED' WHERE status = 'EXECUTED';
-- @@
ALTER TABLE tenant_deletion_requests MODIFY status ENUM('PENDING','APPROVED','REJECTED','SUSPENDED') NOT NULL DEFAULT 'PENDING';
