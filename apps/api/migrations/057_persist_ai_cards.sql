-- Migration 057: Persist Financial KPI Cards in AI Messages
-- @@
ALTER TABLE ai_messages ADD COLUMN IF NOT EXISTS cards JSON NULL;
-- @@
