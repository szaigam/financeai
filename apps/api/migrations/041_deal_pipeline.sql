-- Deal pipeline analytics.
--
-- Each stage gets a default win probability, used to weight the pipeline, and a flag for the stage that counts as won,
-- so win rate is won deals over deals that reached a closed stage. A deal may override its stage's probability.
ALTER TABLE deal_stages
  ADD COLUMN win_probability DECIMAL(5,2) NULL,
  ADD COLUMN is_won BOOLEAN NOT NULL DEFAULT FALSE,
  ADD CONSTRAINT chk_stage_probability CHECK (win_probability IS NULL OR win_probability BETWEEN 0 AND 100);
-- @@
UPDATE deal_stages SET win_probability = CASE code
  WHEN 'ORIGINATION' THEN 10 WHEN 'SCREENING' THEN 20 WHEN 'DILIGENCE' THEN 40 WHEN 'NEGOTIATION' THEN 60
  WHEN 'SIGNED' THEN 90 WHEN 'CLOSED' THEN 100 WHEN 'ABANDONED' THEN 0 END;
-- @@
UPDATE deal_stages SET is_won = TRUE WHERE code = 'CLOSED';
-- @@
ALTER TABLE deals
  ADD COLUMN probability DECIMAL(5,2) NULL,
  ADD CONSTRAINT chk_deal_probability CHECK (probability IS NULL OR probability BETWEEN 0 AND 100);
-- @@
-- When each deal entered each stage, so the pipeline can be read as at any date.
CREATE TABLE deal_stage_events (
  id CHAR(36) PRIMARY KEY,
  deal_id CHAR(36) NOT NULL,
  from_stage VARCHAR(24) NULL,
  to_stage VARCHAR(24) NOT NULL,
  happened_at DATETIME(3) NOT NULL,
  actor_id CHAR(36) NULL,
  INDEX idx_deal_event (deal_id, happened_at),
  CONSTRAINT fk_event_deal FOREIGN KEY (deal_id) REFERENCES deals(id),
  CONSTRAINT fk_event_stage FOREIGN KEY (to_stage) REFERENCES deal_stages(code)
) ENGINE=InnoDB;
-- @@
-- History so far, from the audit trail: creation enters the first stage; a direct change or an approved request
-- enters the stage it names.
INSERT INTO deal_stage_events (id, deal_id, from_stage, to_stage, happened_at, actor_id)
  SELECT UUID(), d.id, NULL, (SELECT code FROM deal_stages ORDER BY sort_order LIMIT 1), d.created_at, d.owner_id FROM deals d;
-- @@
INSERT INTO deal_stage_events (id, deal_id, from_stage, to_stage, happened_at, actor_id)
  SELECT UUID(), a.subject_id, JSON_UNQUOTE(JSON_EXTRACT(a.detail, '$.from')), JSON_UNQUOTE(JSON_EXTRACT(a.detail, '$.to')), a.created_at, a.actor_id
  FROM audit_log a JOIN deals d ON d.id = a.subject_id
  WHERE a.subject_type = 'deal' AND a.action IN ('deal.stage_changed', 'deal.stage_approved')
    AND JSON_UNQUOTE(JSON_EXTRACT(a.detail, '$.to')) IN (SELECT code FROM deal_stages);
-- @@
UPDATE master_definitions SET locked_columns = CONCAT_WS(',', NULLIF(locked_columns, ''), 'is_won') WHERE table_name = 'deal_stages';
