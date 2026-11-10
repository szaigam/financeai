-- Audit P3-1: tenant_id and entity_id columns that no index started with. Every tenant-scoped query filters on them.
ALTER TABLE accounting_periods ADD INDEX idx_accounting_periods_tenant_id (tenant_id);
-- @@
ALTER TABLE account_substantiations ADD INDEX idx_account_substantiations_entity_id (entity_id);
-- @@
ALTER TABLE ai_inference_audit ADD INDEX idx_ai_inference_audit_entity_id (entity_id);
-- @@
ALTER TABLE ai_knowledge_documents ADD INDEX idx_ai_knowledge_documents_entity_id (entity_id);
-- @@
ALTER TABLE bad_debt_writeoffs ADD INDEX idx_bad_debt_writeoffs_entity_id (entity_id);
-- @@
ALTER TABLE bank_accounts ADD INDEX idx_bank_accounts_tenant_id (tenant_id);
-- @@
ALTER TABLE bank_statement_lines ADD INDEX idx_bank_statement_lines_tenant_id (tenant_id);
-- @@
ALTER TABLE cost_layers ADD INDEX idx_cost_layers_tenant_id (tenant_id);
-- @@
ALTER TABLE covenant_tests ADD INDEX idx_covenant_tests_tenant_id (tenant_id);
-- @@
ALTER TABLE debt_transactions ADD INDEX idx_debt_transactions_tenant_id (tenant_id);
-- @@
ALTER TABLE depreciation_runs ADD INDEX idx_depreciation_runs_tenant_id (tenant_id);
-- @@
ALTER TABLE fixed_assets ADD INDEX idx_fixed_assets_tenant_id (tenant_id);
-- @@
ALTER TABLE impersonation_audit_log ADD INDEX idx_impersonation_audit_log_tenant_id (tenant_id);
-- @@
ALTER TABLE import_batches ADD INDEX idx_import_batches_entity_id (entity_id);
-- @@
ALTER TABLE payments ADD INDEX idx_payments_tenant_id (tenant_id);
-- @@
ALTER TABLE payment_events ADD INDEX idx_payment_events_tenant_id (tenant_id);
-- @@
ALTER TABLE plan_lines ADD INDEX idx_plan_lines_tenant_id (tenant_id);
-- @@
ALTER TABLE project_allocations ADD INDEX idx_project_allocations_tenant_id (tenant_id);
-- @@
ALTER TABLE project_contracts ADD INDEX idx_project_contracts_tenant_id (tenant_id);
-- @@
ALTER TABLE revenue_recognitions ADD INDEX idx_revenue_recognitions_tenant_id (tenant_id);
-- @@
ALTER TABLE sync_runs ADD INDEX idx_sync_runs_tenant_id (tenant_id);
-- @@
ALTER TABLE tax_rates ADD INDEX idx_tax_rates_tenant_id (tenant_id);
-- @@
ALTER TABLE tax_registrations ADD INDEX idx_tax_registrations_tenant_id (tenant_id);
-- @@
ALTER TABLE tax_returns ADD INDEX idx_tax_returns_tenant_id (tenant_id);
-- @@
ALTER TABLE user_sessions ADD INDEX idx_user_sessions_tenant_id (tenant_id);
-- @@
ALTER TABLE warehouses ADD INDEX idx_warehouses_tenant_id (tenant_id);
