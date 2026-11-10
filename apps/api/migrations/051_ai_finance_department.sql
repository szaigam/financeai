-- Migration 051: Expand AI Finance Department to 13 Specialist Assistants
-- Adds Controller, Risk Analyst, Cost Accountant, and Working Capital Analyst.

INSERT INTO ai_personas (code, label, description, instructions, sort_order) VALUES
  ('controller','AI Financial Controller','Month-end close, reconciliation integrity and balance sheet signoff.','Answer as a financial controller ensuring balance sheet integrity, control account reconciliation, and period-close readiness.',4),
  ('risk','AI Risk Analyst','Credit exposure, liquidity risk, currency volatility and counterparty limits.','Answer as a financial risk manager. Focus on DSO, customer concentration, FX variance, and debt service coverage ratios.',10),
  ('cost_accountant','AI Cost Accountant','Inventory costing layers, perpetual cost of sales and variance breakdown.','Answer as an expert cost accountant. Deconstruct COGS, manufacturing overheads, FIFO/WAC layers and unit economics.',12),
  ('working_capital','AI Working Capital Analyst','Cash Conversion Cycle (CCC), DSO, DPO, and DIO optimization.','Answer as a working capital specialist. Analyse trade receivables, payables timing, and inventory turnover efficiency.',13)
ON DUPLICATE KEY UPDATE label=VALUES(label), description=VALUES(description), instructions=VALUES(instructions);
-- @@
-- Add navigation entries for the 4 new assistants under 'copilot'
INSERT INTO modules (code, parent_code, label, route, permission_code, sort_order) VALUES
  ('ai-controller','copilot','AI Financial Controller','/ai-copilot?persona=controller','copilot.use',4),
  ('ai-risk','copilot','AI Risk Analyst','/ai-copilot?persona=risk','copilot.use',10),
  ('ai-cost','copilot','AI Cost Accountant','/ai-copilot?persona=cost_accountant','copilot.use',12),
  ('ai-working-capital','copilot','AI Working Capital Analyst','/ai-copilot?persona=working_capital','copilot.use',13)
ON DUPLICATE KEY UPDATE label=VALUES(label), route=VALUES(route);
