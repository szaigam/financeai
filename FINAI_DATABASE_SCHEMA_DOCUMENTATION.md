# FinAI Suite: database schema

Generated from the `financeai_v2` database by `scripts/schema-doc.mjs`; regenerate it after each migration rather than editing it.
Migrations applied: 92 (latest `095_model_result_status.sql`). Tables: 396.

## How to read it

- **Tenant scope**: the table carries `tenant_id`; every query filters on it. Tables without it are platform reference data (currencies, standards, statuses) or are scoped through their parent row.
- **Company scope**: the table carries `entity_id` (a legal entity / company).
- **Audit columns**: which of created_at, updated_at, created_by, updated_by the table has. Posted accounting records are never updated in place: corrections are reversing journals, and every action is in `audit_log`.
- **Versioning**: tables whose name ends in `_versions` or `_history` keep every prior state; their parent holds the current one.
- **Rollback**: migrations are forward-only. Each one is rehearsed on a restored copy of live and applied after a backup; the rollback is that backup.

## Summary

| Table | Tenant | Company | Audit columns | Foreign keys | Approx. rows |
|---|---|---|---|---|---|
| [accounting_periods](#accounting-periods) | yes | yes |  | 1 | 0 |
| [accounting_standards](#accounting-standards) |  |  |  |  | 9 |
| [accounts](#accounts) | yes |  | created_at | 3 | 0 |
| [account_substantiations](#account-substantiations) | yes | yes |  | 3 | 0 |
| [account_subtypes](#account-subtypes) |  |  |  | 1 | 19 |
| [account_templates](#account-templates) |  |  |  | 2 | 58 |
| [add_ons](#add-ons) |  |  | created_at | 1 | 0 |
| [add_on_grants](#add-on-grants) |  |  |  | 1 | 0 |
| [aging_buckets](#aging-buckets) |  |  |  |  | 5 |
| [ai_conversations](#ai-conversations) | yes | yes | created_at, updated_at | 4 | 0 |
| [ai_inference_audit](#ai-inference-audit) | yes | yes | created_at |  | 0 |
| [ai_knowledge_chunks](#ai-knowledge-chunks) |  |  | created_at | 1 | 0 |
| [ai_knowledge_documents](#ai-knowledge-documents) | yes | yes | created_at, created_by | 1 | 0 |
| [ai_messages](#ai-messages) |  |  | created_at | 1 | 0 |
| [ai_models](#ai-models) |  |  | created_at, updated_at |  | 5 |
| [ai_personas](#ai-personas) |  |  |  |  | 13 |
| [ai_providers](#ai-providers) |  |  |  |  | 3 |
| [ai_routing_policies](#ai-routing-policies) |  |  | created_at |  | 0 |
| [ai_token_packages](#ai-token-packages) |  |  |  |  | 4 |
| [ai_token_transactions](#ai-token-transactions) | yes |  | created_at |  | 0 |
| [ai_tool_calls](#ai-tool-calls) |  |  | created_at | 1 | 0 |
| [analysis_measures](#analysis-measures) |  |  |  |  | 39 |
| [announcement_severities](#announcement-severities) |  |  |  |  | 3 |
| [anomaly_reviews](#anomaly-reviews) | yes | yes | created_at | 5 | 0 |
| [anomaly_review_statuses](#anomaly-review-statuses) |  |  |  |  | 4 |
| [anomaly_rules](#anomaly-rules) |  |  |  |  | 8 |
| [anomaly_rule_params](#anomaly-rule-params) |  |  |  | 1 | 15 |
| [anomaly_statement_lines](#anomaly-statement-lines) |  |  |  |  | 18 |
| [approval_rules](#approval-rules) | yes |  | created_at, created_by | 3 | 0 |
| [asset_classes](#asset-classes) | yes |  | created_at | 5 | 0 |
| [asset_class_templates](#asset-class-templates) |  |  |  | 1 | 3 |
| [audit_engagements](#audit-engagements) | yes | yes | created_at, created_by | 3 | 0 |
| [audit_engagement_types](#audit-engagement-types) |  |  |  |  | 3 |
| [audit_findings](#audit-findings) |  |  | created_at, created_by | 2 | 0 |
| [audit_log](#audit-log) | yes |  | created_at |  | 0 |
| [audit_samples](#audit-samples) |  |  | created_at, created_by | 1 | 0 |
| [audit_workpapers](#audit-workpapers) |  |  | created_at, created_by | 1 | 0 |
| [automation_exceptions](#automation-exceptions) | yes | yes |  | 2 | 0 |
| [automation_rules](#automation-rules) | yes |  | created_at, created_by | 3 | 0 |
| [bad_debt_writeoffs](#bad-debt-writeoffs) | yes | yes | created_at, created_by | 4 | 0 |
| [bank_accounts](#bank-accounts) | yes | yes | created_at | 3 | 0 |
| [bank_statement_lines](#bank-statement-lines) | yes |  | created_at | 3 | 0 |
| [benford_bands](#benford-bands) |  |  |  | 1 | 8 |
| [benford_tests](#benford-tests) |  |  |  |  | 2 |
| [capability_api_rules](#capability-api-rules) |  |  |  | 1 | 17 |
| [cash_flow_tags](#cash-flow-tags) |  |  |  |  | 5 |
| [check_definitions](#check-definitions) |  |  |  |  | 5 |
| [close_tasks](#close-tasks) | yes | yes |  | 4 | 0 |
| [close_task_templates](#close-task-templates) |  |  |  |  | 9 |
| [collection_reminders](#collection-reminders) | yes | yes | created_at, created_by | 4 | 0 |
| [company_data_categories](#company-data-categories) |  |  |  |  | 24 |
| [company_data_tables](#company-data-tables) |  |  |  | 1 | 126 |
| [company_deletion_jobs](#company-deletion-jobs) | yes |  | created_at | 2 | 0 |
| [company_deletion_job_statuses](#company-deletion-job-statuses) |  |  |  |  | 5 |
| [company_deletion_rules](#company-deletion-rules) |  |  |  |  | 13 |
| [company_statuses](#company-statuses) |  |  |  |  | 2 |
| [company_types](#company-types) |  |  |  |  | 9 |
| [completion_methods](#completion-methods) |  |  |  |  | 2 |
| [compliance_audit_log](#compliance-audit-log) | yes |  | created_at |  | 0 |
| [compliance_completions](#compliance-completions) |  |  | created_at | 1 | 0 |
| [compliance_obligations](#compliance-obligations) | yes | yes | created_at, created_by | 4 | 0 |
| [connections](#connections) | yes | yes | created_at, updated_at, created_by | 4 | 0 |
| [connection_datasets](#connection-datasets) |  |  |  | 2 | 0 |
| [connection_records](#connection-records) |  |  |  | 2 | 0 |
| [connection_value_maps](#connection-value-maps) |  |  |  | 1 | 0 |
| [connector_datasets](#connector-datasets) |  |  |  | 2 | 33 |
| [connector_priorities](#connector-priorities) |  |  |  |  | 4 |
| [connector_types](#connector-types) |  |  |  | 1 | 8 |
| [connector_webhook_deliveries](#connector-webhook-deliveries) |  |  |  | 1 | 0 |
| [connector_webhook_events](#connector-webhook-events) | yes |  | created_at | 3 | 0 |
| [consolidation_adjustments](#consolidation-adjustments) | yes |  | created_at, created_by | 1 | 0 |
| [consolidation_adjustment_lines](#consolidation-adjustment-lines) |  | yes |  | 3 | 0 |
| [consolidation_groups](#consolidation-groups) | yes |  | created_at, created_by | 2 | 0 |
| [control_accounts](#control-accounts) | yes |  |  | 3 | 0 |
| [control_account_roles](#control-account-roles) |  |  |  |  | 39 |
| [costing_methods](#costing-methods) |  |  |  |  | 3 |
| [costing_method_standards](#costing-method-standards) |  |  |  | 2 | 0 |
| [cost_layers](#cost-layers) | yes |  | created_at | 2 | 0 |
| [covenants](#covenants) | yes | yes | created_at, created_by | 5 | 0 |
| [covenant_operators](#covenant-operators) |  |  |  |  | 2 |
| [covenant_statuses](#covenant-statuses) |  |  |  |  | 4 |
| [covenant_tests](#covenant-tests) | yes |  |  | 3 | 0 |
| [credit_note_reasons](#credit-note-reasons) |  |  |  |  | 5 |
| [currencies](#currencies) |  |  |  |  | 162 |
| [dashboard_charts](#dashboard-charts) |  |  |  |  | 6 |
| [dashboard_layouts](#dashboard-layouts) | yes |  | updated_at, updated_by | 1 | 0 |
| [dashboard_widgets](#dashboard-widgets) |  |  |  | 1 | 10 |
| [day_count_conventions](#day-count-conventions) |  |  |  |  | 3 |
| [deals](#deals) | yes | yes | created_at, updated_at | 5 | 0 |
| [deal_actions](#deal-actions) |  |  | created_at, created_by | 4 | 0 |
| [deal_documents](#deal-documents) |  |  |  | 5 | 0 |
| [deal_document_statuses](#deal-document-statuses) |  |  |  |  | 3 |
| [deal_findings](#deal-findings) |  |  |  | 5 | 0 |
| [deal_risk_levels](#deal-risk-levels) |  |  |  |  | 3 |
| [deal_stages](#deal-stages) |  |  |  |  | 7 |
| [deal_stage_events](#deal-stage-events) |  |  |  | 2 | 0 |
| [deal_stage_requests](#deal-stage-requests) |  |  |  | 2 | 0 |
| [deal_tasks](#deal-tasks) |  |  | created_at | 2 | 0 |
| [deal_task_areas](#deal-task-areas) |  |  |  |  | 8 |
| [deal_types](#deal-types) |  |  |  |  | 5 |
| [debt_facilities](#debt-facilities) | yes | yes | created_at, created_by | 10 | 0 |
| [debt_transactions](#debt-transactions) | yes | yes | created_at, created_by | 5 | 0 |
| [debt_transaction_kinds](#debt-transaction-kinds) |  |  |  |  | 3 |
| [depreciation_lines](#depreciation-lines) |  |  |  | 2 | 0 |
| [depreciation_methods](#depreciation-methods) |  |  |  |  | 3 |
| [depreciation_runs](#depreciation-runs) | yes | yes | created_at, created_by | 3 | 0 |
| [dimensions](#dimensions) | yes |  | created_at | 2 | 0 |
| [dimension_types](#dimension-types) |  |  |  |  | 5 |
| [documents](#documents) | yes | yes | created_at, updated_at, created_by | 6 | 0 |
| [document_lines](#document-lines) |  |  |  | 5 | 0 |
| [document_line_dimensions](#document-line-dimensions) |  |  |  | 2 | 0 |
| [document_sequences](#document-sequences) |  | yes |  | 1 | 0 |
| [document_types](#document-types) |  |  |  | 1 | 7 |
| [dupont_models](#dupont-models) |  |  |  | 1 | 2 |
| [dupont_steps](#dupont-steps) |  |  |  | 3 | 8 |
| [ecl_rates](#ecl-rates) |  | yes | updated_at, updated_by | 2 | 0 |
| [ecl_runs](#ecl-runs) | yes | yes | created_at, created_by | 2 | 0 |
| [email_delivery_logs](#email-delivery-logs) | yes |  |  |  | 0 |
| [email_templates](#email-templates) |  |  | updated_at |  | 3 |
| [employees](#employees) | yes | yes | created_at | 4 | 0 |
| [employee_salary_items](#employee-salary-items) |  |  |  | 2 | 0 |
| [employee_statuses](#employee-statuses) |  |  |  |  | 3 |
| [entity_financial_assumptions](#entity-financial-assumptions) |  | yes | created_at, updated_at, updated_by | 1 | 0 |
| [entity_financial_assumption_history](#entity-financial-assumption-history) | yes | yes |  | 1 | 0 |
| [entity_kpi_targets](#entity-kpi-targets) | yes | yes | updated_at, updated_by | 2 | 0 |
| [exchange_rates](#exchange-rates) | yes |  | created_at | 3 | 0 |
| [expense_categories](#expense-categories) | yes |  | created_at | 2 | 0 |
| [expense_category_templates](#expense-category-templates) |  |  |  |  | 4 |
| [expense_claims](#expense-claims) | yes | yes | created_at | 6 | 0 |
| [expense_lines](#expense-lines) |  |  |  | 2 | 0 |
| [expense_line_dimensions](#expense-line-dimensions) |  |  |  | 2 | 0 |
| [expense_policies](#expense-policies) |  | yes |  | 2 | 0 |
| [facility_rate_changes](#facility-rate-changes) |  |  | created_at, created_by | 1 | 0 |
| [facility_types](#facility-types) |  |  |  |  | 4 |
| [figure_bases](#figure-bases) |  |  |  |  | 3 |
| [finance_models](#finance-models) | yes | yes | created_at, updated_at, created_by | 4 | 0 |
| [finance_model_versions](#finance-model-versions) |  |  | created_at, created_by | 1 | 0 |
| [finance_summary_lines](#finance-summary-lines) |  |  |  |  | 14 |
| [financial_calculation_results](#financial-calculation-results) | yes | yes |  | 1 | 0 |
| [financial_calculation_runs](#financial-calculation-runs) | yes | yes |  | 3 | 0 |
| [financial_formula_conflicts](#financial-formula-conflicts) |  |  |  |  | 8 |
| [financial_formula_definitions](#financial-formula-definitions) |  |  | created_at, updated_at, updated_by |  | 97 |
| [financial_formula_dependencies](#financial-formula-dependencies) |  |  |  | 1 | 305 |
| [financial_formula_versions](#financial-formula-versions) |  |  | created_by | 1 | 98 |
| [finding_severities](#finding-severities) |  |  |  |  | 3 |
| [fixed_assets](#fixed-assets) | yes | yes | created_at, created_by | 5 | 0 |
| [forecast_sources](#forecast-sources) |  |  |  | 1 | 5 |
| [formula_versions](#formula-versions) |  |  |  |  | 9 |
| [fpa_views](#fpa-views) |  |  |  |  | 4 |
| [fx_monetary_classes](#fx-monetary-classes) |  |  |  |  | 9 |
| [fx_revaluation_lines](#fx-revaluation-lines) |  |  |  | 3 | 0 |
| [fx_revaluation_runs](#fx-revaluation-runs) | yes | yes | created_at, created_by | 3 | 0 |
| [gateway_country_defaults](#gateway-country-defaults) |  |  |  | 1 | 0 |
| [gateway_currencies](#gateway-currencies) |  |  |  | 1 | 5 |
| [goods_receipts](#goods-receipts) |  |  | created_at, created_by | 1 | 0 |
| [goods_receipt_lines](#goods-receipt-lines) |  |  |  | 2 | 0 |
| [group_members](#group-members) | yes | yes | created_at, created_by | 3 | 0 |
| [health_score_bands](#health-score-bands) |  |  |  |  | 3 |
| [health_score_components](#health-score-components) |  |  |  |  | 6 |
| [impersonation_audit_log](#impersonation-audit-log) | yes |  | created_at |  | 0 |
| [impersonation_requests](#impersonation-requests) | yes |  | created_at |  | 0 |
| [import_batches](#import-batches) | yes | yes | created_at, created_by | 2 | 0 |
| [import_journals](#import-journals) |  |  |  | 1 | 0 |
| [import_kinds](#import-kinds) |  |  |  |  | 5 |
| [import_rows](#import-rows) |  |  |  | 1 | 0 |
| [industries](#industries) |  |  |  |  | 18 |
| [integration_catalog](#integration-catalog) |  |  |  |  | 9 |
| [intercompany_transactions](#intercompany-transactions) | yes |  | created_at, created_by | 5 | 0 |
| [intercompany_types](#intercompany-types) |  |  |  |  | 5 |
| [investment_holdings](#investment-holdings) | yes | yes | created_at, created_by | 6 | 0 |
| [investment_types](#investment-types) |  |  |  |  | 5 |
| [invitations](#invitations) | yes |  | created_at, created_by | 1 | 0 |
| [invoice_tax_rules](#invoice-tax-rules) |  |  | created_at |  | 0 |
| [items](#items) | yes |  | created_at | 5 | 0 |
| [item_entity_values](#item-entity-values) |  | yes |  | 2 | 0 |
| [item_types](#item-types) |  |  |  |  | 4 |
| [job_runs](#job-runs) | yes |  |  | 1 | 0 |
| [journals](#journals) | yes | yes | created_at, updated_at, created_by | 2 | 0 |
| [journal_lines](#journal-lines) | yes |  |  | 3 | 0 |
| [journal_line_dimensions](#journal-line-dimensions) |  |  |  | 2 | 0 |
| [journal_templates](#journal-templates) | yes | yes | created_at, created_by | 3 | 0 |
| [jurisdictions](#jurisdictions) |  |  |  |  | 280 |
| [kpi_definitions](#kpi-definitions) |  |  |  |  | 9 |
| [legal_entities](#legal-entities) | yes |  | created_at, updated_at | 7 | 0 |
| [liquidity_scenarios](#liquidity-scenarios) | yes |  | created_at | 1 | 0 |
| [liquidity_scenario_templates](#liquidity-scenario-templates) |  |  |  |  | 3 |
| [loan_schedule_lines](#loan-schedule-lines) |  |  |  | 1 | 0 |
| [login_failures](#login-failures) |  |  |  |  | 0 |
| [mapping_methods](#mapping-methods) |  |  |  |  | 6 |
| [market_prices](#market-prices) | yes |  | created_at | 3 | 0 |
| [master_definitions](#master-definitions) |  |  |  | 1 | 135 |
| [master_groups](#master-groups) |  |  |  |  | 13 |
| [maturity_buckets](#maturity-buckets) |  |  |  |  | 6 |
| [mfa_challenges](#mfa-challenges) |  |  |  | 1 | 0 |
| [model_kinds](#model-kinds) |  |  |  | 1 | 17 |
| [modules](#modules) |  |  |  | 3 | 143 |
| [module_api_prefixes](#module-api-prefixes) |  |  |  | 1 | 67 |
| [module_capabilities](#module-capabilities) |  |  |  | 2 | 13 |
| [module_dependencies](#module-dependencies) |  |  |  | 2 | 0 |
| [module_metrics](#module-metrics) |  |  |  | 1 | 177 |
| [module_release_states](#module-release-states) |  |  |  |  | 7 |
| [notification_reads](#notification-reads) |  |  |  | 1 | 0 |
| [notification_topics](#notification-topics) |  |  |  |  | 4 |
| [observation_rules](#observation-rules) |  |  |  |  | 4 |
| [oidc_flows](#oidc-flows) |  |  |  | 1 | 0 |
| [oidc_providers](#oidc-providers) | yes |  | created_at | 1 | 0 |
| [operational_events](#operational-events) | yes | yes | created_at, created_by | 2 | 0 |
| [operator_areas](#operator-areas) |  |  |  |  | 8 |
| [operator_roles](#operator-roles) |  |  |  |  | 4 |
| [operator_role_areas](#operator-role-areas) |  |  |  | 2 | 20 |
| [operator_sessions](#operator-sessions) |  |  | created_at | 1 | 0 |
| [organisation_settings](#organisation-settings) | yes |  | updated_at | 1 | 0 |
| [parties](#parties) | yes |  | created_at | 3 | 0 |
| [party_credit_limits](#party-credit-limits) |  | yes |  | 2 | 0 |
| [payments](#payments) | yes | yes | created_at, updated_at, created_by | 6 | 0 |
| [payment_allocations](#payment-allocations) |  |  |  | 2 | 0 |
| [payment_checkouts](#payment-checkouts) | yes |  | created_at, created_by | 1 | 0 |
| [payment_events](#payment-events) | yes |  |  |  | 0 |
| [payment_frequencies](#payment-frequencies) |  |  |  |  | 4 |
| [payment_gateways](#payment-gateways) |  |  |  |  | 2 |
| [payroll_component_types](#payroll-component-types) |  |  |  |  | 3 |
| [payroll_runs](#payroll-runs) | yes | yes | created_at, created_by | 7 | 0 |
| [payroll_run_lines](#payroll-run-lines) |  |  |  | 3 | 0 |
| [payroll_run_types](#payroll-run-types) |  |  |  |  | 2 |
| [peer_benchmarks](#peer-benchmarks) | yes | yes | created_at, created_by | 3 | 0 |
| [permissions](#permissions) |  |  |  |  | 57 |
| [pitchbooks](#pitchbooks) | yes | yes | created_at, updated_at, created_by | 4 | 0 |
| [pitchbook_sections](#pitchbook-sections) |  |  |  | 3 | 0 |
| [pitchbook_section_types](#pitchbook-section-types) |  |  |  |  | 7 |
| [plans](#plans) |  |  |  |  | 3 |
| [plan_account_tags](#plan-account-tags) | yes |  |  | 3 | 0 |
| [plan_account_tag_templates](#plan-account-tag-templates) |  |  |  | 1 | 3 |
| [plan_assumptions](#plan-assumptions) |  |  |  | 1 | 0 |
| [plan_assumption_values](#plan-assumption-values) |  |  |  | 1 | 0 |
| [plan_capabilities](#plan-capabilities) |  |  |  | 2 | 39 |
| [plan_change_requests](#plan-change-requests) | yes |  |  | 2 | 0 |
| [plan_confidence_levels](#plan-confidence-levels) |  |  |  |  | 3 |
| [plan_drivers](#plan-drivers) |  |  |  | 3 | 0 |
| [plan_forecast_methods](#plan-forecast-methods) |  |  |  |  | 3 |
| [plan_forecast_runs](#plan-forecast-runs) |  |  | created_at, created_by | 2 | 0 |
| [plan_limit_kinds](#plan-limit-kinds) |  |  |  |  | 6 |
| [plan_lines](#plan-lines) | yes |  |  | 6 | 0 |
| [plan_line_sources](#plan-line-sources) |  |  |  |  | 4 |
| [plan_modules](#plan-modules) |  |  |  | 2 | 408 |
| [plan_scenarios](#plan-scenarios) | yes | yes | created_at, updated_at, created_by | 4 | 0 |
| [plan_scenario_adjustments](#plan-scenario-adjustments) |  |  |  | 3 | 0 |
| [plan_scenario_assumptions](#plan-scenario-assumptions) |  |  |  | 1 | 0 |
| [plan_scenario_shocks](#plan-scenario-shocks) |  |  |  | 1 | 8 |
| [plan_scenario_types](#plan-scenario-types) |  |  |  |  | 5 |
| [plan_variance_directions](#plan-variance-directions) |  |  |  |  | 6 |
| [plan_versions](#plan-versions) | yes | yes | created_at, updated_at, created_by | 5 | 0 |
| [plan_version_kinds](#plan-version-kinds) |  |  |  |  | 2 |
| [plan_version_statuses](#plan-version-statuses) |  |  |  |  | 4 |
| [plan_views](#plan-views) |  |  |  |  | 11 |
| [plan_view_rules](#plan-view-rules) |  |  |  | 1 | 11 |
| [platform_announcements](#platform-announcements) |  |  | created_at, created_by | 2 | 0 |
| [platform_audit_log](#platform-audit-log) |  |  | created_at |  | 0 |
| [platform_email_providers](#platform-email-providers) |  |  | created_at |  | 0 |
| [platform_operators](#platform-operators) |  |  | created_at | 1 | 0 |
| [platform_sequences](#platform-sequences) |  |  |  |  | 2 |
| [platform_settings](#platform-settings) |  |  |  |  | 63 |
| [projects](#projects) | yes | yes | created_at, created_by | 5 | 0 |
| [project_account_classes](#project-account-classes) | yes |  |  | 3 | 0 |
| [project_account_class_templates](#project-account-class-templates) |  |  |  | 1 | 5 |
| [project_allocations](#project-allocations) | yes | yes | created_at, created_by | 3 | 0 |
| [project_allocation_lines](#project-allocation-lines) |  |  |  | 2 | 0 |
| [project_allocation_types](#project-allocation-types) |  |  |  | 2 | 2 |
| [project_budgets](#project-budgets) |  |  |  | 2 | 0 |
| [project_contracts](#project-contracts) | yes | yes | created_at, created_by | 4 | 0 |
| [project_cost_classes](#project-cost-classes) |  |  |  |  | 5 |
| [project_statuses](#project-statuses) |  |  |  |  | 5 |
| [purchase_bill_links](#purchase-bill-links) |  |  |  | 2 | 0 |
| [purchase_orders](#purchase-orders) | yes | yes | created_at, updated_at, created_by | 4 | 0 |
| [purchase_order_lines](#purchase-order-lines) |  |  |  | 2 | 0 |
| [rate_bases](#rate-bases) |  |  |  |  | 2 |
| [rate_shocks](#rate-shocks) |  |  |  |  | 3 |
| [ratio_categories](#ratio-categories) |  |  |  |  | 6 |
| [ratio_compositions](#ratio-compositions) |  |  |  | 2 | 3 |
| [ratio_definitions](#ratio-definitions) |  |  |  | 4 | 40 |
| [ratio_units](#ratio-units) |  |  |  |  | 8 |
| [reminder_levels](#reminder-levels) |  |  |  |  | 3 |
| [repayment_methods](#repayment-methods) |  |  |  |  | 4 |
| [reporting_scales](#reporting-scales) |  |  |  |  | 6 |
| [report_definitions](#report-definitions) | yes |  | created_at, updated_at, created_by | 2 | 0 |
| [report_packs](#report-packs) | yes | yes | created_at, created_by | 2 | 0 |
| [report_pack_sections](#report-pack-sections) |  |  |  | 2 | 0 |
| [report_schedules](#report-schedules) | yes | yes | created_at, created_by | 3 | 0 |
| [report_schedule_frequencies](#report-schedule-frequencies) |  |  |  |  | 3 |
| [report_sources](#report-sources) |  |  |  |  | 3 |
| [revenue_recognitions](#revenue-recognitions) | yes | yes | created_at, created_by | 4 | 0 |
| [risks](#risks) | yes | yes | created_at, updated_at, created_by | 3 | 0 |
| [risk_categories](#risk-categories) |  |  |  |  | 7 |
| [risk_ratings](#risk-ratings) |  |  |  |  | 3 |
| [roles](#roles) |  |  |  |  | 5 |
| [role_fpa_views](#role-fpa-views) |  |  |  | 2 | 5 |
| [role_kpis](#role-kpis) |  |  |  | 2 | 30 |
| [role_permissions](#role-permissions) |  |  |  | 2 | 153 |
| [salary_components](#salary-components) |  |  |  | 4 | 0 |
| [salary_structures](#salary-structures) | yes | yes | created_at | 2 | 0 |
| [scheduled_cash_items](#scheduled-cash-items) | yes | yes | created_at, created_by | 3 | 0 |
| [scheduled_jobs](#scheduled-jobs) |  |  |  |  | 2 |
| [schema_migrations](#schema-migrations) |  |  |  |  | 91 |
| [score_components](#score-components) |  |  |  | 2 | 36 |
| [score_models](#score-models) |  |  |  |  | 7 |
| [score_profiles](#score-profiles) |  |  |  | 1 | 2 |
| [score_zones](#score-zones) |  |  |  | 1 | 14 |
| [source_conflict_decisions](#source-conflict-decisions) | yes | yes |  | 2 | 0 |
| [statement_checks](#statement-checks) |  |  |  |  | 17 |
| [statement_frequencies](#statement-frequencies) |  |  |  |  | 4 |
| [statement_imports](#statement-imports) | yes | yes | created_at, updated_at, created_by | 4 | 0 |
| [statement_import_columns](#statement-import-columns) |  |  |  | 2 | 0 |
| [statement_import_journals](#statement-import-journals) |  |  |  | 2 | 0 |
| [statement_import_lines](#statement-import-lines) |  |  |  | 1 | 0 |
| [statement_kinds](#statement-kinds) |  |  |  |  | 3 |
| [statement_lines](#statement-lines) |  |  |  |  | 51 |
| [statement_line_maps](#statement-line-maps) |  | yes | updated_at, updated_by | 3 | 0 |
| [statement_line_map_history](#statement-line-map-history) | yes | yes |  | 1 | 0 |
| [statement_line_meanings](#statement-line-meanings) |  |  |  | 2 | 119 |
| [statement_line_rules](#statement-line-rules) |  |  |  | 2 | 105 |
| [statement_meanings](#statement-meanings) |  |  |  |  | 14 |
| [statement_total_patterns](#statement-total-patterns) |  |  |  |  | 48 |
| [status_labels](#status-labels) |  |  |  |  | 29 |
| [stock_documents](#stock-documents) | yes | yes | created_at, created_by | 5 | 0 |
| [stock_document_types](#stock-document-types) |  |  |  |  | 8 |
| [stock_lines](#stock-lines) |  |  |  | 4 | 0 |
| [subledgers](#subledgers) |  |  |  | 1 | 2 |
| [subscription_credit_notes](#subscription-credit-notes) | yes |  |  | 3 | 0 |
| [subscription_events](#subscription-events) | yes |  |  | 2 | 0 |
| [subscription_event_types](#subscription-event-types) |  |  |  |  | 10 |
| [subscription_invoices](#subscription-invoices) | yes |  |  | 1 | 0 |
| [subscription_payments](#subscription-payments) | yes |  | created_at | 2 | 0 |
| [subscription_refunds](#subscription-refunds) | yes |  | created_at | 3 | 0 |
| [subscription_transitions](#subscription-transitions) |  |  |  |  | 10 |
| [support_categories](#support-categories) |  |  |  |  | 4 |
| [support_messages](#support-messages) |  |  | created_at | 1 | 0 |
| [support_tickets](#support-tickets) | yes |  | created_at, updated_at | 3 | 0 |
| [sync_frequencies](#sync-frequencies) |  |  |  |  | 4 |
| [sync_runs](#sync-runs) | yes |  | created_by | 2 | 0 |
| [sync_run_logs](#sync-run-logs) |  |  | created_at | 1 | 0 |
| [sync_targets](#sync-targets) |  |  |  | 1 | 7 |
| [tasks](#tasks) | yes | yes | created_at, updated_at, created_by | 6 | 0 |
| [task_attachments](#task-attachments) |  |  | created_at | 2 | 0 |
| [task_comments](#task-comments) |  |  | created_at | 2 | 0 |
| [task_priorities](#task-priorities) |  |  |  |  | 4 |
| [task_statuses](#task-statuses) |  |  |  |  | 5 |
| [tax_codes](#tax-codes) | yes |  | created_at | 3 | 0 |
| [tax_filing_frequencies](#tax-filing-frequencies) |  |  |  |  | 3 |
| [tax_forms](#tax-forms) |  |  | created_at, created_by | 2 | 0 |
| [tax_form_boxes](#tax-form-boxes) |  |  |  | 1 | 0 |
| [tax_form_box_terms](#tax-form-box-terms) |  |  |  | 4 | 0 |
| [tax_form_mappings](#tax-form-mappings) | yes |  | updated_at, updated_by | 2 | 0 |
| [tax_packs](#tax-packs) |  |  |  | 3 | 10 |
| [tax_pack_rates](#tax-pack-rates) |  |  |  | 1 | 25 |
| [tax_rates](#tax-rates) | yes |  | created_at | 1 | 0 |
| [tax_registrations](#tax-registrations) | yes | yes | created_at | 4 | 0 |
| [tax_returns](#tax-returns) | yes | yes | created_at | 4 | 0 |
| [tax_return_lines](#tax-return-lines) |  |  |  | 2 | 0 |
| [tax_types](#tax-types) |  |  |  |  | 4 |
| [tenants](#tenants) |  |  | created_at |  | 0 |
| [tenant_add_ons](#tenant-add-ons) | yes |  | created_at, created_by | 2 | 0 |
| [tenant_ai_token_credits](#tenant-ai-token-credits) | yes |  | updated_at | 1 | 0 |
| [tenant_capability_overrides](#tenant-capability-overrides) | yes |  |  | 2 | 0 |
| [tenant_deletion_requests](#tenant-deletion-requests) | yes |  | created_at |  | 0 |
| [tenant_export_jobs](#tenant-export-jobs) | yes |  | created_at |  | 0 |
| [tenant_jurisdictions](#tenant-jurisdictions) | yes |  |  | 2 | 0 |
| [tenant_module_overrides](#tenant-module-overrides) | yes |  |  | 2 | 0 |
| [tenant_roles](#tenant-roles) | yes |  | created_at, updated_at, created_by | 1 | 0 |
| [tenant_role_permissions](#tenant-role-permissions) |  |  |  | 2 | 0 |
| [tenant_standards](#tenant-standards) | yes |  |  | 2 | 0 |
| [tenant_status](#tenant-status) | yes |  |  | 1 | 0 |
| [tenant_subscriptions](#tenant-subscriptions) | yes |  | updated_at | 2 | 0 |
| [treasury_policies](#treasury-policies) | yes | yes | updated_at, updated_by | 2 | 0 |
| [usage_daily](#usage-daily) | yes |  |  | 2 | 0 |
| [usage_events](#usage-events) | yes |  |  | 2 | 0 |
| [usage_meters](#usage-meters) |  |  |  |  | 5 |
| [users](#users) | yes |  | created_at | 1 | 0 |
| [user_announcement_dismissals](#user-announcement-dismissals) |  |  |  | 2 | 0 |
| [user_entities](#user-entities) |  | yes |  | 2 | 0 |
| [user_entity_roles](#user-entity-roles) |  | yes |  | 4 | 0 |
| [user_fpa_views](#user-fpa-views) |  |  | updated_at | 2 | 0 |
| [user_identities](#user-identities) |  |  | created_at | 2 | 0 |
| [user_mfa](#user-mfa) |  |  | created_at | 1 | 0 |
| [user_navigation_items](#user-navigation-items) | yes |  |  | 2 | 0 |
| [user_notification_prefs](#user-notification-prefs) |  |  |  | 2 | 0 |
| [user_recovery_codes](#user-recovery-codes) |  |  |  | 1 | 0 |
| [user_roles](#user-roles) |  |  |  | 2 | 0 |
| [user_security](#user-security) |  |  |  | 1 | 0 |
| [user_sessions](#user-sessions) | yes |  | created_at | 1 | 0 |
| [user_tenant_roles](#user-tenant-roles) |  |  |  | 2 | 0 |
| [warehouses](#warehouses) | yes | yes | created_at | 1 | 0 |
| [workflow_actions](#workflow-actions) |  |  |  | 1 | 0 |
| [workflow_definitions](#workflow-definitions) | yes |  | created_at, updated_at, created_by | 2 | 0 |
| [workflow_instances](#workflow-instances) | yes | yes |  | 3 | 0 |
| [workflow_instance_steps](#workflow-instance-steps) |  |  |  | 1 | 0 |
| [workflow_steps](#workflow-steps) |  |  |  | 3 | 0 |
| [workflow_subject_types](#workflow-subject-types) |  |  |  |  | 0 |

## Tables

### accounting_periods

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| name | varchar(32) | no |  |  |
| start_date | date | no |  |  |
| end_date | date | no |  |  |
| status | varchar(16) | no | 'OPEN' |  |
| closed_by | char(36) | yes | NULL |  |
| closed_at | datetime(3) | yes | NULL |  |

Foreign keys: `entity_id` → `legal_entities.id`.

Primary key: `id`. Indexes: `idx_accounting_periods_tenant_id` (tenant_id); unique `uq_period` (entity_id,start_date).

Checks: `chk_period_dates`: `end_date` >= `start_date`; `chk_period_status`: `status` in ('OPEN','CLOSED').

### accounting_standards

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| name | varchar(96) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |

Primary key: `code`.

### accounts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| subtype | varchar(32) | no |  | MUL |
| cash_flow_tag | varchar(16) | no |  | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `cash_flow_tag` → `cash_flow_tags.code`; `subtype` → `account_subtypes.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_account_subtype` (subtype); `fk_account_tag` (cash_flow_tag); unique `uq_account_code` (tenant_id,code).

### account_substantiations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| account_id | char(36) | no |  | MUL |
| supported_balance | decimal(19,4) | no |  |  |
| evidence_reference | varchar(255) | no |  |  |
| prepared_by | char(36) | no |  |  |
| prepared_at | datetime(3) | no |  |  |
| reviewed_by | char(36) | yes | NULL |  |
| reviewed_at | datetime(3) | yes | NULL |  |

Foreign keys: `account_id` → `accounts.id`; `period_id` → `accounting_periods.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_subst_account` (account_id); `fk_subst_tenant` (tenant_id); `idx_account_substantiations_entity_id` (entity_id); unique `uq_substantiation` (period_id,account_id).

Checks: `chk_substantiation_reviewer`: `reviewed_by` is null or `reviewed_by` <> `prepared_by`.

### account_subtypes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| account_type | varchar(16) | no |  |  |
| statement | char(2) | no |  |  |
| section | varchar(32) | no |  |  |
| normal_side | varchar(6) | no |  |  |
| is_debt | tinyint(1) | no | 0 |  |
| default_cash_flow_tag | varchar(16) | no |  | MUL |
| sort_order | int(11) | no |  |  |
| code_start | int(11) | yes | NULL |  |

Foreign keys: `default_cash_flow_tag` → `cash_flow_tags.code`.

Primary key: `code`. Indexes: `fk_subtype_tag` (default_cash_flow_tag).

Checks: `chk_subtype_side`: `normal_side` in ('DEBIT','CREDIT'); `chk_subtype_statement`: `statement` in ('BS','PL'); `chk_subtype_type`: `account_type` in ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE').

### account_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| template_code | varchar(32) | no |  | PRI |
| code | varchar(32) | no |  | PRI |
| name | varchar(160) | no |  |  |
| subtype | varchar(32) | no |  | MUL |
| cash_flow_tag | varchar(16) | no |  | MUL |

Foreign keys: `cash_flow_tag` → `cash_flow_tags.code`; `subtype` → `account_subtypes.code`.

Primary key: `template_code,code`. Indexes: `fk_template_subtype` (subtype); `fk_template_tag` (cash_flow_tag).

### add_ons

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| name | varchar(96) | no |  |  |
| description | varchar(400) | no |  |  |
| price | decimal(19,4) | yes | NULL |  |
| currency | char(3) | yes | NULL | MUL |
| billing_period | varchar(12) | yes | NULL |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no | 100 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `currency` → `currencies.code`.

Primary key: `code`. Indexes: `fk_add_on_currency` (currency).

Checks: `chk_add_on_price`: `price` is null or `price` >= 0.

### add_on_grants

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| add_on_code | varchar(32) | no |  | PRI |
| grant_kind | varchar(12) | no |  | PRI |
| target_code | varchar(64) | no |  | PRI |
| quantity | int(11) | yes | NULL |  |

Foreign keys: `add_on_code` → `add_ons.code`.

Primary key: `add_on_code,grant_kind,target_code`.

Checks: `chk_grant_kind`: `grant_kind` in ('LIMIT','MODULE','CAPABILITY'); `chk_grant_quantity`: `grant_kind` = 'LIMIT' and `quantity` > 0 or `grant_kind` <> 'LIMIT' and `quantity` is null.

### aging_buckets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| sort_order | int(11) | no |  | PRI |
| label | varchar(32) | no |  |  |
| from_days | int(11) | no |  |  |
| to_days | int(11) | yes | NULL |  |

Primary key: `sort_order`.

### ai_conversations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| user_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| persona_code | varchar(24) | no |  | MUL |
| title | varchar(160) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `persona_code` → `ai_personas.code`; `tenant_id` → `tenants.id`; `user_id` → `users.id`.

Primary key: `id`. Indexes: `fk_ai_conv_entity` (entity_id); `fk_ai_conv_persona` (persona_code); `fk_ai_conv_tenant` (tenant_id); `idx_ai_user` (user_id,updated_at).

### ai_inference_audit

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| user_id | char(36) | yes | NULL |  |
| provider_code | varchar(24) | yes | NULL | MUL |
| entity_id | char(36) | yes | NULL | MUL |
| conversation_id | char(36) | yes | NULL | MUL |
| model_id | varchar(64) | no |  |  |
| agent_code | varchar(32) | no |  |  |
| purpose | varchar(16) | no | 'ANSWER' |  |
| attempt | int(11) | no | 1 |  |
| outcome | varchar(16) | no | 'OK' |  |
| http_status | int(11) | yes | NULL |  |
| error_message | varchar(255) | yes | NULL |  |
| prompt_tokens | int(11) | no | 0 |  |
| completion_tokens | int(11) | no | 0 |  |
| estimated_cost | decimal(14,6) | yes | NULL |  |
| latency_ms | decimal(10,2) | no | 0.00 |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: `idx_ai_audit_conversation` (conversation_id); `idx_ai_audit_provider` (provider_code,created_at); `idx_ai_audit_tenant` (tenant_id,created_at); `idx_ai_inference_audit_entity_id` (entity_id).

### ai_knowledge_chunks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| document_id | char(36) | no |  | MUL |
| chunk_index | int(11) | no |  |  |
| content_text | longtext | no |  |  |
| token_count | int(11) | no | 0 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `document_id` → `ai_knowledge_documents.id`.

Primary key: `id`. Indexes: `idx_chunk_doc` (document_id).

### ai_knowledge_documents

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | yes | NULL | MUL |
| entity_id | char(36) | yes | NULL | MUL |
| title | varchar(255) | no |  |  |
| document_type | varchar(64) | no |  |  |
| content_text | longtext | no |  |  |
| chunk_count | int(11) | no | 0 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `idx_ai_doc_tenant` (tenant_id,entity_id); `idx_ai_knowledge_documents_entity_id` (entity_id).

### ai_messages

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| conversation_id | char(36) | no |  | MUL |
| role | varchar(12) | no |  |  |
| content | longtext | no |  |  |
| provider_code | varchar(24) | yes | NULL |  |
| model | varchar(64) | yes | NULL |  |
| input_tokens | int(11) | no | 0 |  |
| output_tokens | int(11) | no | 0 |  |
| sources | longtext | yes | NULL |  |
| unmatched_figures | text | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| cards | longtext | yes | NULL |  |

Foreign keys: `conversation_id` → `ai_conversations.id`.

Primary key: `id`. Indexes: `idx_ai_message` (conversation_id,created_at).

Checks: `cards`: json_valid(`cards`); `chk_ai_role`: `role` in ('USER','ASSISTANT').

### ai_models

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | varchar(64) | no |  | PRI |
| name | varchar(128) | no |  |  |
| provider_code | varchar(32) | no |  | MUL |
| context_window | int(11) | no | 8192 |  |
| max_output_tokens | int(11) | no | 2048 |  |
| temperature | decimal(3,2) | no | 0.10 |  |
| priority_tier | enum('PRIMARY','SECONDARY','FALLBACK') | no | 'PRIMARY' |  |
| is_active | tinyint(1) | no | 1 |  |
| cost_per_1k_input | decimal(10,6) | no | 0.000000 |  |
| cost_per_1k_output | decimal(10,6) | no | 0.000000 |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: `idx_ai_model_provider` (provider_code).

### ai_personas

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| description | varchar(255) | no |  |  |
| instructions | varchar(1000) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### ai_providers

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| adapter | varchar(24) | no |  |  |
| model | varchar(64) | no |  |  |
| api_key_env | varchar(64) | no |  |  |
| request_options | text | no |  |  |
| is_enabled | tinyint(1) | no | 0 |  |
| is_default | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |
| api_key_enc | text | yes | NULL |  |
| input_price_per_mtok | decimal(12,4) | yes | NULL |  |
| output_price_per_mtok | decimal(12,4) | yes | NULL |  |

Primary key: `code`.

Checks: `chk_provider_options`: json_valid(`request_options`).

### ai_routing_policies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | varchar(64) | no |  | PRI |
| name | varchar(128) | no |  |  |
| primary_model_id | varchar(64) | no |  |  |
| fallback_model_id | varchar(64) | yes | NULL |  |
| routing_strategy | enum('PRIORITY','COST_AWARE','LATENCY_AWARE') | no | 'PRIORITY' |  |
| circuit_breaker_threshold | int(11) | no | 5 |  |
| retry_count | int(11) | no | 3 |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`.

### ai_token_packages

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| name | varchar(96) | no |  |  |
| token_amount | bigint(20) | no |  |  |
| price | decimal(10,2) | no |  |  |
| currency | varchar(3) | no | 'USD' |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no | 100 |  |

Primary key: `code`.

### ai_token_transactions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| type | enum('PURCHASE','GRANT','CONSUMPTION','REFUND','EXPIRATION','ADJUSTMENT') | no |  |  |
| token_amount | bigint(20) | no |  |  |
| balance_after | bigint(20) | no |  |  |
| reference | varchar(128) | yes | NULL |  |
| performed_by | varchar(64) | no |  |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: `idx_token_tx_tenant` (tenant_id,created_at).

### ai_tool_calls

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| message_id | char(36) | no |  | MUL |
| tool | varchar(64) | no |  |  |
| input | text | no |  |  |
| ok | tinyint(1) | no |  |  |
| error | varchar(255) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `message_id` → `ai_messages.id`.

Primary key: `id`. Indexes: `idx_ai_call` (message_id).

### analysis_measures

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| measure_key | varchar(40) | no |  | PRI |
| label | varchar(80) | no |  |  |
| sort_order | int(11) | no |  |  |
| in_growth | tinyint(1) | no | 0 |  |
| notable_growth_pct | decimal(7,2) | yes | NULL |  |
| rise_is_bad | tinyint(1) | no | 0 |  |

Primary key: `measure_key`.

### announcement_severities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| tone | varchar(16) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_announcement_tone`: `tone` in ('info','warning','negative').

### anomaly_reviews

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| journal_id | char(36) | no |  | UNI |
| rule_codes | varchar(255) | no |  |  |
| status_code | varchar(16) | no |  | MUL |
| note | varchar(1000) | yes | NULL |  |
| reviewed_by | char(36) | no |  | MUL |
| reviewed_at | datetime(3) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `reviewed_by` → `users.id`; `status_code` → `anomaly_review_statuses.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_anomaly_review_entity` (entity_id); `fk_anomaly_review_status` (status_code); `fk_anomaly_review_user` (reviewed_by); `idx_anomaly_review_entity` (tenant_id,entity_id); unique `uq_anomaly_review_journal` (journal_id).

### anomaly_review_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| is_closed | tinyint(1) | no |  |  |
| requires_note | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### anomaly_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| name | varchar(80) | no |  |  |
| description | varchar(400) | no |  |  |
| weight | int(11) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### anomaly_rule_params

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| rule_code | varchar(24) | no |  | PRI |
| param_key | varchar(32) | no |  | PRI |
| value | varchar(64) | no |  |  |
| description | varchar(200) | no |  |  |

Foreign keys: `rule_code` → `anomaly_rules.code`.

Primary key: `rule_code,param_key`.

### anomaly_statement_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| measure_key | varchar(48) | no |  | PRI |
| label | varchar(96) | no |  |  |
| statement | varchar(4) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `measure_key`.

Checks: `chk_anomaly_line_statement`: `statement` in ('PL','BS').

### approval_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| min_amount | decimal(19,4) | no |  |  |
| role_code | varchar(32) | yes | NULL | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| tenant_role_code | varchar(32) | yes | NULL | MUL |
| approver_code | varchar(32) | yes | NULL |  |

Foreign keys: `role_code` → `roles.code`; `tenant_id` → `tenants.id`; `tenant_role_code` → `tenant_roles.code`.

Primary key: `id`. Indexes: `fk_approval_role` (role_code); `fk_approval_tenant` (tenant_id); `fk_approval_tenant_role` (tenant_role_code).

Checks: `chk_approval_role_one`: `role_code` is null <> (`tenant_role_code` is null).

### asset_classes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(96) | no |  |  |
| method | varchar(24) | no |  | MUL |
| life_months | int(11) | no |  |  |
| cost_account_id | char(36) | no |  | MUL |
| depreciation_account_id | char(36) | no |  | MUL |
| expense_account_id | char(36) | no |  | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `cost_account_id` → `accounts.id`; `depreciation_account_id` → `accounts.id`; `expense_account_id` → `accounts.id`; `method` → `depreciation_methods.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_class_cost` (cost_account_id); `fk_class_dep` (depreciation_account_id); `fk_class_exp` (expense_account_id); `fk_class_method` (method); unique `uq_asset_class` (tenant_id,code).

Checks: `chk_class_life`: `life_months` > 0.

### asset_class_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| name | varchar(96) | no |  |  |
| method | varchar(24) | no |  | MUL |
| life_months | int(11) | no |  |  |
| cost_account_code | varchar(32) | no |  |  |
| depreciation_account_code | varchar(32) | no |  |  |
| expense_account_code | varchar(32) | no |  |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `method` → `depreciation_methods.code`.

Primary key: `code`. Indexes: `fk_classtpl_method` (method).

### audit_engagements

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| type_code | varchar(24) | no |  | MUL |
| period_from | date | no |  |  |
| period_to | date | no |  |  |
| lead_name | varchar(160) | yes | NULL |  |
| is_open | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`; `type_code` → `audit_engagement_types.code`.

Primary key: `id`. Indexes: `fk_engagement_tenant` (tenant_id); `fk_engagement_type` (type_code); unique `uq_engagement_code` (entity_id,code).

### audit_engagement_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### audit_findings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| engagement_id | char(36) | no |  | MUL |
| title | varchar(160) | no |  |  |
| detail | varchar(2000) | no |  |  |
| severity_code | varchar(16) | no |  | MUL |
| corrective_action | varchar(1000) | yes | NULL |  |
| action_owner | varchar(160) | yes | NULL |  |
| due_on | date | yes | NULL |  |
| closed_at | datetime(3) | yes | NULL |  |
| closed_by | char(36) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `engagement_id` → `audit_engagements.id`; `severity_code` → `finding_severities.code`.

Primary key: `id`. Indexes: `fk_finding_engagement` (engagement_id); `fk_finding_severity` (severity_code).

### audit_log

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| seq | bigint(20) | no |  | PRI |
| id | char(36) | no |  | UNI |
| tenant_id | char(36) | no |  | MUL |
| actor_id | char(36) | no |  |  |
| actor_name | varchar(160) | no |  |  |
| action | varchar(64) | no |  |  |
| subject_type | varchar(32) | no |  |  |
| subject_id | char(36) | no |  |  |
| detail | text | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Primary key: `seq`. Indexes: unique `id` (id); `idx_audit_subject` (tenant_id,subject_type,subject_id); `idx_audit_time` (tenant_id,seq).

### audit_samples

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| engagement_id | char(36) | no |  | MUL |
| seed | varchar(64) | no |  |  |
| method | varchar(96) | no |  |  |
| population_size | int(11) | no |  |  |
| journal_ids | longtext | no |  |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `engagement_id` → `audit_engagements.id`.

Primary key: `id`. Indexes: `fk_sample_engagement` (engagement_id).

### audit_workpapers

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| engagement_id | char(36) | no |  | MUL |
| title | varchar(160) | no |  |  |
| evidence_reference | varchar(255) | no |  |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `engagement_id` → `audit_engagements.id`.

Primary key: `id`. Indexes: `fk_workpaper_engagement` (engagement_id).

### automation_exceptions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| check_code | varchar(32) | no |  |  |
| fingerprint | varchar(96) | no |  |  |
| title | varchar(255) | no |  |  |
| link | varchar(160) | yes | NULL |  |
| severity_code | varchar(16) | no |  |  |
| status | varchar(12) | no | 'OPEN' |  |
| first_seen_at | datetime(3) | no |  |  |
| last_seen_at | datetime(3) | no |  |  |
| resolved_at | datetime(3) | yes | NULL |  |
| resolved_by_name | varchar(160) | yes | NULL |  |
| resolution_note | varchar(255) | yes | NULL |  |

Foreign keys: `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_exception_entity` (entity_id); unique `uq_exception` (tenant_id,fingerprint).

Checks: `chk_exception_status`: `status` in ('OPEN','CLEARED','DISMISSED').

### automation_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| check_code | varchar(32) | no |  | MUL |
| threshold | int(11) | no |  |  |
| severity_code | varchar(16) | no |  | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `check_code` → `check_definitions.code`; `severity_code` → `finding_severities.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_rule_check` (check_code); `fk_rule_severity` (severity_code); unique `uq_rule` (tenant_id,check_code).

Checks: `chk_rule_threshold`: `threshold` >= 0.

### bad_debt_writeoffs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| invoice_id | char(36) | no |  | MUL |
| credit_note_id | char(36) | no |  | MUL |
| allocation_payment_id | char(36) | yes | NULL | MUL |
| charge_to | varchar(12) | no |  |  |
| reason | varchar(255) | no |  |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `allocation_payment_id` → `payments.id`; `credit_note_id` → `documents.id`; `invoice_id` → `documents.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_writeoff_invoice` (invoice_id); `fk_writeoff_note` (credit_note_id); `fk_writeoff_payment` (allocation_payment_id); `fk_writeoff_tenant` (tenant_id); `idx_bad_debt_writeoffs_entity_id` (entity_id).

Checks: `chk_writeoff_charge`: `charge_to` in ('EXPENSE','ALLOWANCE').

### bank_accounts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| account_id | char(36) | no |  | MUL |
| name | varchar(160) | no |  |  |
| account_number | varchar(64) | yes | NULL |  |
| currency | char(3) | no |  | MUL |
| opening_balance | decimal(19,4) | no | 0.0000 |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `account_id` → `accounts.id`; `currency` → `currencies.code`; `entity_id` → `legal_entities.id`.

Primary key: `id`. Indexes: `fk_bank_currency` (currency); `fk_bank_gl` (account_id); `idx_bank_accounts_tenant_id` (tenant_id); unique `uq_bank_account` (entity_id,account_id).

### bank_statement_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| bank_account_id | char(36) | no |  | MUL |
| line_date | date | no |  |  |
| description | varchar(255) | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| amount | decimal(19,4) | no |  |  |
| import_hash | char(64) | no |  |  |
| matched_line_id | char(36) | yes | NULL | UNI |
| matched_by | char(36) | yes | NULL |  |
| matched_at | datetime(3) | yes | NULL |  |
| journal_id | char(36) | yes | NULL | MUL |
| created_at | datetime(3) | no |  |  |

Foreign keys: `bank_account_id` → `bank_accounts.id`; `journal_id` → `journals.id`; `matched_line_id` → `journal_lines.id`.

Primary key: `id`. Indexes: `fk_statement_journal` (journal_id); `idx_bank_statement_lines_tenant_id` (tenant_id); `idx_statement_open` (bank_account_id,matched_line_id,line_date); unique `uq_statement_import` (bank_account_id,import_hash); unique `uq_statement_match` (matched_line_id).

### benford_bands

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| test_code | varchar(16) | no |  | PRI |
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| max_mad | decimal(10,6) | yes | NULL |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `test_code` → `benford_tests.code`.

Primary key: `test_code,code`.

### benford_tests

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| digits | int(11) | no |  |  |
| chi_square_critical | decimal(10,4) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_benford_digits`: `digits` in (1,2).

### capability_api_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | int(11) | no |  | PRI |
| capability_code | varchar(64) | no |  | MUL |
| http_method | varchar(8) | no | '*' |  |
| path_pattern | varchar(160) | no |  |  |

Foreign keys: `capability_code` → `module_capabilities.code`.

Primary key: `id`. Indexes: unique `uq_capability_rule` (capability_code,http_method,path_pattern).

Checks: `chk_rule_method`: `http_method` in ('*','GET','POST','PUT','PATCH','DELETE'); `chk_rule_path`: `path_pattern` like '/api/%'.

### cash_flow_tags

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### check_definitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| threshold_label | varchar(64) | no |  |  |
| default_threshold | int(11) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### close_tasks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| template_code | varchar(32) | no |  | MUL |
| evidence_reference | varchar(255) | yes | NULL |  |
| prepared_by | char(36) | yes | NULL |  |
| prepared_at | datetime(3) | yes | NULL |  |
| reviewed_by | char(36) | yes | NULL |  |
| reviewed_at | datetime(3) | yes | NULL |  |

Foreign keys: `entity_id` → `legal_entities.id`; `period_id` → `accounting_periods.id`; `template_code` → `close_task_templates.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_close_entity` (entity_id); `fk_close_template` (template_code); `fk_close_tenant` (tenant_id); unique `uq_close_task` (period_id,template_code).

Checks: `chk_close_reviewer`: `reviewed_by` is null or `reviewed_by` <> `prepared_by`.

### close_task_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| title | varchar(160) | no |  |  |
| area | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### collection_reminders

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| party_id | char(36) | no |  | MUL |
| level | int(11) | no |  | MUL |
| as_of | date | no |  |  |
| amount | decimal(19,4) | no |  |  |
| currency | char(3) | no |  |  |
| letter | text | no |  |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `level` → `reminder_levels.level`; `party_id` → `parties.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_reminder_entity` (entity_id); `fk_reminder_level` (level); `fk_reminder_tenant` (tenant_id); `idx_reminder_party` (party_id,created_at).

### company_data_categories

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(80) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### company_data_tables

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| table_name | varchar(64) | no |  | PRI |
| category_code | varchar(24) | no |  | MUL |

Foreign keys: `category_code` → `company_data_categories.code`.

Primary key: `table_name`. Indexes: `fk_company_data_category` (category_code).

### company_deletion_jobs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| deleted_company_id | char(36) | no |  |  |
| company_name | varchar(160) | no |  |  |
| status_code | varchar(16) | no |  | MUL |
| stage | varchar(120) | yes | NULL |  |
| progress_percent | tinyint(4) | no | 0 |  |
| impact_json | longtext | yes | NULL |  |
| report_json | longtext | yes | NULL |  |
| error_text | varchar(2000) | yes | NULL |  |
| attempts | int(11) | no | 0 |  |
| requested_by | char(36) | no |  |  |
| requested_by_name | varchar(160) | no |  |  |
| created_at | datetime(3) | no |  |  |
| started_at | datetime(3) | yes | NULL |  |
| finished_at | datetime(3) | yes | NULL |  |

Foreign keys: `status_code` → `company_deletion_job_statuses.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `idx_deletion_status` (status_code); `idx_deletion_tenant` (tenant_id,created_at).

### company_deletion_job_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| is_final | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### company_deletion_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| table_name | varchar(64) | no |  | PRI |
| column_name | varchar(64) | no |  | PRI |
| rule_code | varchar(16) | no |  | PRI |
| ref_table | varchar(64) | no |  |  |
| ref_column | varchar(64) | no | 'id' |  |
| message | varchar(400) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `table_name,column_name,rule_code`.

Checks: `chk_deletion_rule`: `rule_code` in ('LINK','BLOCK','CSV_LIST','JSON_LIST').

### company_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| description | varchar(255) | no |  |  |
| allows_postings | tinyint(1) | no |  |  |
| is_default_listed | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### company_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(80) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### completion_methods

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| needs_estimate | tinyint(1) | no |  |  |
| needs_percent | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### compliance_audit_log

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| operator_id | varchar(64) | no |  |  |
| action | varchar(96) | no |  |  |
| details_json | text | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: `idx_comp_audit_tenant` (tenant_id,created_at).

### compliance_completions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| obligation_id | char(36) | no |  | MUL |
| due_on | date | no |  |  |
| completed_on | date | no |  |  |
| evidence_reference | varchar(255) | no |  |  |
| completed_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `obligation_id` → `compliance_obligations.id`.

Primary key: `id`. Indexes: `fk_completion_obligation` (obligation_id).

### compliance_obligations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| title | varchar(160) | no |  |  |
| jurisdiction_code | char(2) | no |  | MUL |
| authority | varchar(160) | yes | NULL |  |
| is_regulatory_report | tinyint(1) | no | 0 |  |
| frequency_code | varchar(16) | no |  | MUL |
| next_due_on | date | no |  |  |
| owner_name | varchar(160) | yes | NULL |  |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `frequency_code` → `payment_frequencies.code`; `jurisdiction_code` → `jurisdictions.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_obligation_entity` (entity_id); `fk_obligation_frequency` (frequency_code); `fk_obligation_jurisdiction` (jurisdiction_code); `fk_obligation_tenant` (tenant_id).

### connections

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | yes | NULL | MUL |
| connector_code | varchar(24) | no |  | MUL |
| name | varchar(96) | no |  |  |
| status | varchar(16) | no | 'NEW' |  |
| settings | text | no |  |  |
| credentials_enc | text | yes | NULL |  |
| credentials_updated_at | datetime(3) | yes | NULL |  |
| feed_token_hash | char(64) | yes | NULL | UNI |
| oauth_state | char(43) | yes | NULL | UNI |
| last_test_at | datetime(3) | yes | NULL |  |
| last_test_ok | tinyint(1) | yes | NULL |  |
| last_test_message | varchar(500) | yes | NULL |  |
| last_success_at | datetime(3) | yes | NULL |  |
| created_by | char(36) | no |  | MUL |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |
| disconnected_at | datetime(3) | yes | NULL |  |

Foreign keys: `connector_code` → `connector_types.code`; `created_by` → `users.id`; `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_connection_creator` (created_by); `fk_connection_entity` (entity_id); `fk_connection_type` (connector_code); unique `uq_connection_feed` (feed_token_hash); unique `uq_connection_name` (tenant_id,name); unique `uq_connection_oauth` (oauth_state).

Checks: `chk_connection_status`: `status` in ('NEW','CONNECTED','ERROR','DISCONNECTED').

### connection_datasets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| connection_id | char(36) | no |  | PRI |
| dataset_code | varchar(24) | no |  | PRI |
| is_enabled | tinyint(1) | no | 1 | MUL |
| source_config | text | no |  |  |
| field_map | text | no |  |  |
| frequency_code | varchar(16) | no | 'MANUAL' | MUL |
| auto_commit | tinyint(1) | no | 1 |  |
| next_run_at | datetime(3) | yes | NULL |  |
| cursor_value | varchar(64) | yes | NULL |  |
| initial_done | tinyint(1) | no | 0 |  |
| last_success_at | datetime(3) | yes | NULL |  |

Foreign keys: `connection_id` → `connections.id`; `frequency_code` → `sync_frequencies.code`.

Primary key: `connection_id,dataset_code`. Indexes: `fk_cds_frequency` (frequency_code); `idx_dataset_due` (is_enabled,next_run_at).

### connection_records

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| connection_id | char(36) | no |  | PRI |
| dataset_code | varchar(24) | no |  | PRI |
| external_id | varchar(190) | no |  | PRI |
| fingerprint | char(64) | no |  |  |
| run_id | char(36) | no |  | MUL |
| imported_at | datetime(3) | no |  |  |

Foreign keys: `connection_id` → `connections.id`; `run_id` → `sync_runs.id`.

Primary key: `connection_id,dataset_code,external_id`. Indexes: `fk_record_run` (run_id).

### connection_value_maps

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| connection_id | char(36) | no |  | PRI |
| column_name | varchar(32) | no |  | PRI |
| source_value | varchar(190) | no |  | PRI |
| target_value | varchar(64) | no |  |  |

Foreign keys: `connection_id` → `connections.id`.

Primary key: `connection_id,column_name,source_value`.

### connector_datasets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| connector_code | varchar(24) | no |  | PRI |
| code | varchar(24) | no |  | PRI |
| label | varchar(96) | no |  |  |
| target_code | varchar(24) | no |  | MUL |
| source_spec | text | no |  |  |
| default_map | text | no |  |  |
| sort_order | int(11) | no |  |  |
| webhook_entities | varchar(160) | yes | NULL |  |

Foreign keys: `connector_code` → `connector_types.code`; `target_code` → `sync_targets.code`.

Primary key: `connector_code,code`. Indexes: `fk_dataset_target` (target_code).

### connector_priorities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### connector_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| slug | varchar(32) | no |  | UNI |
| label | varchar(64) | no |  |  |
| category | varchar(48) | no |  |  |
| acquisition_method | varchar(160) | no |  |  |
| priority_code | varchar(16) | no |  | MUL |
| adapter | varchar(24) | no |  |  |
| auth_kind | varchar(16) | no |  |  |
| direction | varchar(8) | no | 'IN' |  |
| supports_incremental | tinyint(1) | no | 0 |  |
| supports_schedule | tinyint(1) | no | 1 |  |
| settings_spec | text | no |  |  |
| credential_spec | text | no |  |  |
| oauth_spec | text | yes | NULL |  |
| availability_note | varchar(400) | no |  |  |
| module_code | varchar(48) | no |  |  |
| is_enabled | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |
| webhook_scheme | varchar(24) | yes | NULL |  |
| webhook_secret_env | varchar(64) | yes | NULL |  |
| webhook_match_key | varchar(48) | yes | NULL |  |

Foreign keys: `priority_code` → `connector_priorities.code`.

Primary key: `code`. Indexes: `fk_connector_priority` (priority_code); unique `slug` (slug).

Checks: `chk_connector_auth`: `auth_kind` in ('OAUTH2','API_KEY','BASIC','FEED_TOKEN','FILE','NONE'); `chk_connector_direction`: `direction` in ('IN','OUT').

### connector_webhook_deliveries

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| connector_code | varchar(24) | no |  | MUL |
| payload_sha256 | char(64) | no |  |  |
| event_count | int(11) | no | 0 |  |
| received_at | datetime(3) | no |  |  |

Foreign keys: `connector_code` → `connector_types.code`.

Primary key: `id`. Indexes: unique `uq_webhook_delivery` (connector_code,payload_sha256).

### connector_webhook_events

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| delivery_id | char(36) | no |  | MUL |
| tenant_id | char(36) | yes | NULL | MUL |
| connection_id | char(36) | yes | NULL | MUL |
| dataset_code | varchar(24) | yes | NULL |  |
| provider_account | varchar(96) | yes | NULL |  |
| entity_name | varchar(64) | no |  |  |
| external_id | varchar(190) | yes | NULL |  |
| operation | varchar(32) | yes | NULL |  |
| status | varchar(12) | no | 'QUEUED' | MUL |
| attempts | int(11) | no | 0 |  |
| last_error | varchar(500) | yes | NULL |  |
| sync_run_id | char(36) | yes | NULL | MUL |
| claim_token | char(36) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| processed_at | datetime(3) | yes | NULL |  |

Foreign keys: `connection_id` → `connections.id`; `delivery_id` → `connector_webhook_deliveries.id`; `sync_run_id` → `sync_runs.id`.

Primary key: `id`. Indexes: `fk_webhook_event_delivery` (delivery_id); `fk_webhook_event_run` (sync_run_id); `idx_webhook_event_connection` (connection_id,created_at); `idx_webhook_event_queue` (status,created_at); `idx_webhook_event_tenant` (tenant_id).

Checks: `chk_webhook_event_status`: `status` in ('QUEUED','PROCESSING','PROCESSED','UNMATCHED','IGNORED','FAILED').

### consolidation_adjustments

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| group_id | char(36) | no |  | MUL |
| number | varchar(32) | no |  |  |
| adjustment_date | date | no |  |  |
| narration | varchar(500) | no |  |  |
| status | varchar(16) | no | 'PENDING_APPROVAL' |  |
| total | decimal(19,4) | no |  |  |
| created_by | char(36) | no |  |  |
| approved_by | char(36) | yes | NULL |  |
| reason | varchar(500) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `group_id` → `consolidation_groups.id`.

Primary key: `id`. Indexes: `idx_adj_group` (tenant_id,group_id,adjustment_date); unique `uq_cons_adj` (group_id,number).

Checks: `chk_adj_checker`: `approved_by` is null or `approved_by` <> `created_by`; `chk_adj_status`: `status` in ('PENDING_APPROVAL','APPROVED','REJECTED','VOID').

### consolidation_adjustment_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| adjustment_id | char(36) | no |  | PRI |
| line_no | int(11) | no |  | PRI |
| account_id | char(36) | no |  | MUL |
| entity_id | char(36) | yes | NULL | MUL |
| description | varchar(255) | yes | NULL |  |
| debit | decimal(19,4) | no | 0.0000 |  |
| credit | decimal(19,4) | no | 0.0000 |  |

Foreign keys: `account_id` → `accounts.id`; `adjustment_id` → `consolidation_adjustments.id`; `entity_id` → `legal_entities.id`.

Primary key: `adjustment_id,line_no`. Indexes: `fk_adj_line_account` (account_id); `fk_adj_line_entity` (entity_id).

### consolidation_groups

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| presentation_currency | char(3) | no |  | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `presentation_currency` → `currencies.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_cons_group_currency` (presentation_currency); unique `uq_cons_group` (tenant_id,code).

### control_accounts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| role_code | varchar(32) | no |  | PRI |
| account_id | char(36) | no |  | MUL |

Foreign keys: `account_id` → `accounts.id`; `role_code` → `control_account_roles.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,role_code`. Indexes: `fk_control_account` (account_id); `fk_control_role` (role_code).

### control_account_roles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| default_account_code | varchar(32) | no |  |  |
| subledger_only | tinyint(1) | no | 1 |  |

Primary key: `code`.

### costing_methods

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### costing_method_standards

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| method_code | varchar(24) | no |  | PRI |
| standard_code | varchar(16) | no |  | PRI |

Foreign keys: `method_code` → `costing_methods.code`; `standard_code` → `accounting_standards.code`.

Primary key: `method_code,standard_code`. Indexes: `fk_cms_standard` (standard_code).

### cost_layers

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| item_id | char(36) | no |  | MUL |
| warehouse_id | char(36) | no |  | MUL |
| received_on | date | no |  |  |
| qty_remaining | decimal(19,4) | no |  |  |
| value_remaining | decimal(19,4) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `item_id` → `items.id`; `warehouse_id` → `warehouses.id`.

Primary key: `id`. Indexes: `fk_layer_wh` (warehouse_id); `idx_cost_layers_tenant_id` (tenant_id); `idx_layer` (item_id,warehouse_id,received_on).

Checks: `chk_layer_qty`: `qty_remaining` >= 0.

### covenants

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| facility_id | char(36) | yes | NULL | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| ratio_key | varchar(40) | no |  | MUL |
| operator_code | varchar(8) | no |  | MUL |
| threshold | decimal(19,6) | no |  |  |
| warning_margin_pct | decimal(7,4) | no | 0.0000 |  |
| test_view | varchar(8) | no | 'ltm' |  |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `facility_id` → `debt_facilities.id`; `operator_code` → `covenant_operators.code`; `ratio_key` → `ratio_definitions.ratio_key`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_covenant_facility` (facility_id); `fk_covenant_operator` (operator_code); `fk_covenant_ratio` (ratio_key); `fk_covenant_tenant` (tenant_id); unique `uq_covenant` (entity_id,code).

Checks: `chk_covenant_view`: `test_view` in ('period','ytd','ltm').

### covenant_operators

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(8) | no |  | PRI |
| label | varchar(32) | no |  |  |
| symbol | varchar(8) | no |  |  |

Primary key: `code`.

### covenant_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| severity | varchar(16) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### covenant_tests

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| covenant_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| ratio_value | decimal(19,6) | yes | NULL |  |
| threshold | decimal(19,6) | no |  |  |
| operator_code | varchar(8) | no |  |  |
| status_code | varchar(16) | no |  | MUL |
| tested_by | char(36) | no |  |  |
| tested_at | datetime(3) | no |  |  |

Foreign keys: `covenant_id` → `covenants.id`; `period_id` → `accounting_periods.id`; `status_code` → `covenant_statuses.code`.

Primary key: `id`. Indexes: `fk_test_period` (period_id); `fk_test_status` (status_code); `idx_covenant_tests_tenant_id` (tenant_id); `idx_test_covenant` (covenant_id,tested_at).

### credit_note_reasons

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### currencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | char(3) | no |  | PRI |
| name | varchar(64) | no |  |  |
| minor_units | tinyint(4) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |

Primary key: `code`.

### dashboard_charts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| chart_key | varchar(32) | no |  | PRI |
| title | varchar(64) | no |  |  |
| source_note | varchar(96) | no |  |  |
| mark | varchar(8) | no |  |  |
| series | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `chart_key`.

Checks: `chk_chart_mark`: `mark` in ('bar','line','area','polarity').

### dashboard_layouts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| dashboard_code | varchar(24) | no |  | PRI |
| tenant_id | char(36) | no |  | PRI |
| scope_key | varchar(36) | no |  | PRI |
| layout | text | no |  |  |
| updated_by | char(36) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `dashboard_code,tenant_id,scope_key`. Indexes: `fk_layout_tenant` (tenant_id).

### dashboard_widgets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| dashboard_code | varchar(24) | no |  | PRI |
| code | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| description | varchar(160) | no |  |  |
| default_size | tinyint(4) | no | 1 |  |
| default_order | int(11) | no |  |  |
| is_default | tinyint(1) | no | 1 |  |
| permission_code | varchar(48) | yes | NULL | MUL |

Foreign keys: `permission_code` → `permissions.code`.

Primary key: `dashboard_code,code`. Indexes: `fk_widget_permission` (permission_code).

Checks: `chk_widget_size`: `default_size` between 1 and 3.

### day_count_conventions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### deals

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| type_code | varchar(24) | no |  | MUL |
| stage_code | varchar(24) | no |  | MUL |
| counterparty | varchar(160) | no |  |  |
| counterparty_profile | varchar(1000) | yes | NULL |  |
| indicative_value | decimal(19,4) | yes | NULL |  |
| currency | char(3) | no |  |  |
| target_close_on | date | yes | NULL |  |
| owner_id | char(36) | no |  | MUL |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |
| probability | decimal(5,2) | yes | NULL |  |

Foreign keys: `entity_id` → `legal_entities.id`; `owner_id` → `users.id`; `stage_code` → `deal_stages.code`; `tenant_id` → `tenants.id`; `type_code` → `deal_types.code`.

Primary key: `id`. Indexes: `fk_deal_owner` (owner_id); `fk_deal_stage` (stage_code); `fk_deal_tenant` (tenant_id); `fk_deal_type` (type_code); `idx_deal_entity` (entity_id,stage_code); unique `uq_deal_code` (entity_id,code).

Checks: `chk_deal_probability`: `probability` is null or `probability` between 0 and 100.

### deal_actions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| deal_id | char(36) | no |  | MUL |
| finding_id | char(36) | yes | NULL | MUL |
| title | varchar(255) | no |  |  |
| owner_name | varchar(160) | yes | NULL |  |
| due_on | date | yes | NULL |  |
| created_by | char(36) | no |  | MUL |
| created_at | datetime(3) | no |  |  |
| done_by | char(36) | yes | NULL | MUL |
| done_at | datetime(3) | yes | NULL |  |

Foreign keys: `created_by` → `users.id`; `deal_id` → `deals.id`; `done_by` → `users.id`; `finding_id` → `deal_findings.id`.

Primary key: `id`. Indexes: `fk_action_creator` (created_by); `fk_action_doer` (done_by); `fk_action_finding` (finding_id); `ix_action_deal` (deal_id,done_at).

### deal_documents

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| deal_id | char(36) | no |  | MUL |
| area_code | varchar(24) | no |  | MUL |
| title | varchar(255) | no |  |  |
| location | varchar(500) | no |  |  |
| version_no | int(11) | no | 1 |  |
| status_code | varchar(16) | no |  | MUL |
| added_by | char(36) | no |  | MUL |
| added_at | datetime(3) | no |  |  |
| reviewed_by | char(36) | yes | NULL | MUL |
| reviewed_at | datetime(3) | yes | NULL |  |

Foreign keys: `added_by` → `users.id`; `area_code` → `deal_task_areas.code`; `deal_id` → `deals.id`; `reviewed_by` → `users.id`; `status_code` → `deal_document_statuses.code`.

Primary key: `id`. Indexes: `fk_ddoc_adder` (added_by); `fk_ddoc_area` (area_code); `fk_ddoc_reviewer` (reviewed_by); `fk_ddoc_status` (status_code); `ix_ddoc_deal` (deal_id,added_at).

### deal_document_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(40) | no |  |  |
| sort_order | int(11) | no |  |  |
| is_final | tinyint(1) | no | 0 |  |

Primary key: `code`.

### deal_findings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| deal_id | char(36) | no |  | MUL |
| area_code | varchar(24) | no |  | MUL |
| title | varchar(255) | no |  |  |
| detail | text | yes | NULL |  |
| risk_code | varchar(16) | no |  | MUL |
| owner_name | varchar(160) | yes | NULL |  |
| raised_by | char(36) | no |  | MUL |
| raised_at | datetime(3) | no |  |  |
| resolved_by | char(36) | yes | NULL | MUL |
| resolved_at | datetime(3) | yes | NULL |  |
| resolution | varchar(500) | yes | NULL |  |

Foreign keys: `area_code` → `deal_task_areas.code`; `deal_id` → `deals.id`; `raised_by` → `users.id`; `resolved_by` → `users.id`; `risk_code` → `deal_risk_levels.code`.

Primary key: `id`. Indexes: `fk_finding_area` (area_code); `fk_finding_raiser` (raised_by); `fk_finding_resolver` (resolved_by); `fk_finding_risk` (risk_code); `ix_finding_deal` (deal_id,resolved_at).

### deal_risk_levels

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(40) | no |  |  |
| severity_rank | int(11) | no |  |  |
| is_high | tinyint(1) | no | 0 |  |

Primary key: `code`.

### deal_stages

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| needs_approval | tinyint(1) | no | 0 |  |
| is_closed | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |
| win_probability | decimal(5,2) | yes | NULL |  |
| is_won | tinyint(1) | no | 0 |  |

Primary key: `code`.

Checks: `chk_stage_probability`: `win_probability` is null or `win_probability` between 0 and 100.

### deal_stage_events

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| deal_id | char(36) | no |  | MUL |
| from_stage | varchar(24) | yes | NULL |  |
| to_stage | varchar(24) | no |  | MUL |
| happened_at | datetime(3) | no |  |  |
| actor_id | char(36) | yes | NULL |  |

Foreign keys: `deal_id` → `deals.id`; `to_stage` → `deal_stages.code`.

Primary key: `id`. Indexes: `fk_event_stage` (to_stage); `idx_deal_event` (deal_id,happened_at).

### deal_stage_requests

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| deal_id | char(36) | no |  | MUL |
| from_stage | varchar(24) | no |  |  |
| to_stage | varchar(24) | no |  | MUL |
| note | varchar(255) | yes | NULL |  |
| status | varchar(12) | no | 'PENDING' |  |
| requested_by | char(36) | no |  |  |
| requested_at | datetime(3) | no |  |  |
| decided_by | char(36) | yes | NULL |  |
| decided_at | datetime(3) | yes | NULL |  |
| decision_note | varchar(255) | yes | NULL |  |

Foreign keys: `deal_id` → `deals.id`; `to_stage` → `deal_stages.code`.

Primary key: `id`. Indexes: `fk_request_deal` (deal_id); `fk_request_stage` (to_stage).

Checks: `chk_deal_request_checker`: `decided_by` is null or `decided_by` <> `requested_by`; `chk_deal_request_status`: `status` in ('PENDING','APPROVED','REJECTED').

### deal_tasks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| deal_id | char(36) | no |  | MUL |
| area_code | varchar(24) | no |  | MUL |
| title | varchar(255) | no |  |  |
| owner_name | varchar(160) | yes | NULL |  |
| due_on | date | yes | NULL |  |
| evidence_reference | varchar(255) | yes | NULL |  |
| is_done | tinyint(1) | no | 0 |  |
| started_at | datetime(3) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `area_code` → `deal_task_areas.code`; `deal_id` → `deals.id`.

Primary key: `id`. Indexes: `fk_task_area` (area_code); `idx_deal_task` (deal_id).

### deal_task_areas

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### deal_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### debt_facilities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| lender | varchar(160) | no |  |  |
| type_code | varchar(24) | no |  | MUL |
| currency | char(3) | no |  | MUL |
| limit_amount | decimal(19,4) | no |  |  |
| is_committed | tinyint(1) | no | 1 |  |
| rate_basis | varchar(16) | no |  | MUL |
| interest_rate | decimal(9,6) | no |  |  |
| day_count | varchar(16) | no |  | MUL |
| method_code | varchar(24) | no |  | MUL |
| frequency_code | varchar(16) | yes | NULL | MUL |
| term_periods | int(11) | yes | NULL |  |
| start_date | date | no |  |  |
| maturity_date | date | no |  |  |
| liability_account_id | char(36) | no |  | MUL |
| expense_account_id | char(36) | no |  | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `currency` → `currencies.code`; `day_count` → `day_count_conventions.code`; `entity_id` → `legal_entities.id`; `expense_account_id` → `accounts.id`; `frequency_code` → `payment_frequencies.code`; `liability_account_id` → `accounts.id`; `method_code` → `repayment_methods.code`; `rate_basis` → `rate_bases.code`; `tenant_id` → `tenants.id`; `type_code` → `facility_types.code`.

Primary key: `id`. Indexes: `fk_facility_basis` (rate_basis); `fk_facility_currency` (currency); `fk_facility_daycount` (day_count); `fk_facility_expense` (expense_account_id); `fk_facility_frequency` (frequency_code); `fk_facility_liability` (liability_account_id); `fk_facility_method` (method_code); `fk_facility_tenant` (tenant_id); `fk_facility_type` (type_code); unique `uq_facility` (entity_id,code).

Checks: `chk_facility_dates`: `maturity_date` > `start_date`; `chk_facility_rate`: `interest_rate` >= 0.

### debt_transactions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| facility_id | char(36) | no |  | MUL |
| kind | varchar(16) | no |  | MUL |
| txn_date | date | no |  |  |
| principal | decimal(19,4) | no | 0.0000 |  |
| interest | decimal(19,4) | no | 0.0000 |  |
| accrual_from | date | yes | NULL |  |
| accrual_to | date | yes | NULL |  |
| bank_account_id | char(36) | yes | NULL | MUL |
| journal_id | char(36) | yes | NULL | MUL |
| status | varchar(16) | no | 'SUBMITTED' |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `bank_account_id` → `bank_accounts.id`; `entity_id` → `legal_entities.id`; `facility_id` → `debt_facilities.id`; `journal_id` → `journals.id`; `kind` → `debt_transaction_kinds.code`.

Primary key: `id`. Indexes: `fk_debt_txn_bank` (bank_account_id); `fk_debt_txn_entity` (entity_id); `fk_debt_txn_kind` (kind); `idx_debt_transactions_tenant_id` (tenant_id); `idx_debt_txn_facility` (facility_id,status,txn_date); `idx_debt_txn_journal` (journal_id).

Checks: `chk_debt_txn_amounts`: `principal` >= 0 and `interest` >= 0; `chk_debt_txn_status`: `status` in ('SUBMITTED','POSTED','REJECTED','VOID').

### debt_transaction_kinds

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### depreciation_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| run_id | char(36) | no |  | PRI |
| asset_id | char(36) | no |  | PRI |
| amount | decimal(19,4) | no |  |  |
| units | decimal(19,4) | yes | NULL |  |

Foreign keys: `asset_id` → `fixed_assets.id`; `run_id` → `depreciation_runs.id`.

Primary key: `run_id,asset_id`. Indexes: `fk_depline_asset` (asset_id).

### depreciation_methods

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| needs_rate | tinyint(1) | no | 0 |  |
| needs_units | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### depreciation_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| status | varchar(16) | no | 'SUBMITTED' |  |
| total | decimal(19,4) | no |  |  |
| journal_id | char(36) | yes | NULL | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `period_id` → `accounting_periods.id`.

Primary key: `id`. Indexes: `fk_run_journal` (journal_id); `fk_run_period` (period_id); `idx_depreciation_runs_tenant_id` (tenant_id); `idx_run_entity` (entity_id,status).

Checks: `chk_run_status`: `status` in ('SUBMITTED','POSTED','VOID').

### dimensions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| type_code | varchar(16) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`; `type_code` → `dimension_types.code`.

Primary key: `id`. Indexes: `fk_dimension_type` (type_code); unique `uq_dimension` (tenant_id,type_code,code).

### dimension_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### documents

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| party_id | char(36) | no |  | MUL |
| type_code | varchar(32) | no |  | MUL |
| number | varchar(32) | yes | NULL |  |
| document_date | date | no |  |  |
| due_date | date | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| narration | varchar(500) | no |  |  |
| currency | char(3) | no |  | MUL |
| exchange_rate | decimal(19,10) | no | 1.0000000000 |  |
| total | decimal(19,4) | no | 0.0000 |  |
| base_total | decimal(19,4) | no | 0.0000 |  |
| status | varchar(16) | no | 'DRAFT' |  |
| journal_id | char(36) | yes | NULL | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |
| source_payment_id | char(36) | yes | NULL | MUL |
| tax_inclusive | tinyint(1) | no | 0 |  |
| net_total | decimal(19,4) | no | 0.0000 |  |
| tax_total | decimal(19,4) | no | 0.0000 |  |

Foreign keys: `currency` → `currencies.code`; `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `party_id` → `parties.id`; `source_payment_id` → `payments.id`; `type_code` → `document_types.code`.

Primary key: `id`. Indexes: `fk_document_currency` (currency); `fk_document_journal` (journal_id); `fk_document_payment` (source_payment_id); `fk_document_type` (type_code); `idx_document_open` (tenant_id,entity_id,status,due_date); `idx_document_party` (party_id,status); unique `uq_document_number` (entity_id,type_code,number).

Checks: `chk_document_status`: `status` in ('DRAFT','SUBMITTED','POSTED','REJECTED','VOID').

### document_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| document_id | char(36) | no |  | MUL |
| line_no | int(11) | no |  |  |
| account_id | char(36) | no |  | MUL |
| description | varchar(255) | yes | NULL |  |
| quantity | decimal(19,4) | no | 1.0000 |  |
| unit_price | decimal(19,4) | no | 0.0000 |  |
| amount | decimal(19,4) | no | 0.0000 |  |
| tax_rate_id | char(36) | yes | NULL | MUL |
| tax_percent | decimal(7,4) | no | 0.0000 |  |
| tax_amount | decimal(19,4) | no | 0.0000 |  |
| base_amount | decimal(19,4) | no | 0.0000 |  |
| base_tax_amount | decimal(19,4) | no | 0.0000 |  |
| item_id | char(36) | yes | NULL | MUL |
| warehouse_id | char(36) | yes | NULL | MUL |

Foreign keys: `account_id` → `accounts.id`; `document_id` → `documents.id`; `item_id` → `items.id`; `tax_rate_id` → `tax_rates.id`; `warehouse_id` → `warehouses.id`.

Primary key: `id`. Indexes: `fk_docline_account` (account_id); `fk_docline_item` (item_id); `fk_docline_taxrate` (tax_rate_id); `fk_docline_wh` (warehouse_id); unique `uq_document_line` (document_id,line_no).

### document_line_dimensions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| line_id | char(36) | no |  | PRI |
| dimension_id | char(36) | no |  | PRI |

Foreign keys: `dimension_id` → `dimensions.id`; `line_id` → `document_lines.id`.

Primary key: `line_id,dimension_id`. Indexes: `fk_dld_dimension` (dimension_id).

### document_sequences

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| entity_id | char(36) | no |  | PRI |
| sequence_key | varchar(32) | no |  | PRI |
| next_value | bigint(20) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`.

Primary key: `entity_id,sequence_key`.

### document_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| ledger_code | char(2) | no |  | MUL |
| label | varchar(48) | no |  |  |
| direction | tinyint(4) | no |  |  |
| number_prefix | varchar(8) | no |  |  |
| is_system | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `ledger_code` → `subledgers.code`.

Primary key: `code`. Indexes: `fk_document_type_ledger` (ledger_code).

Checks: `chk_document_direction`: `direction` in (1,-1).

### dupont_models

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| result_ratio_key | varchar(40) | no |  | MUL |
| sort_order | int(11) | no |  |  |

Foreign keys: `result_ratio_key` → `ratio_definitions.ratio_key`.

Primary key: `code`. Indexes: `fk_dupont_result` (result_ratio_key).

### dupont_steps

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| model_code | varchar(16) | no |  | PRI |
| step_no | int(11) | no |  | PRI |
| label | varchar(64) | no |  |  |
| formula | varchar(160) | no |  |  |
| numerator_key | varchar(40) | no |  | MUL |
| denominator_key | varchar(40) | no |  | MUL |

Foreign keys: `denominator_key` → `analysis_measures.measure_key`; `model_code` → `dupont_models.code`; `numerator_key` → `analysis_measures.measure_key`.

Primary key: `model_code,step_no`. Indexes: `fk_step_denominator` (denominator_key); `fk_step_numerator` (numerator_key).

### ecl_rates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| entity_id | char(36) | no |  | PRI |
| bucket_order | int(11) | no |  | PRI |
| rate_percent | decimal(9,4) | no |  |  |
| updated_by | char(36) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `bucket_order` → `aging_buckets.sort_order`; `entity_id` → `legal_entities.id`.

Primary key: `entity_id,bucket_order`. Indexes: `fk_ecl_bucket` (bucket_order).

Checks: `chk_ecl_rate`: `rate_percent` between 0 and 100.

### ecl_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| as_of | date | no |  |  |
| required | decimal(19,4) | no |  |  |
| existing | decimal(19,4) | no |  |  |
| adjustment | decimal(19,4) | no |  |  |
| detail | longtext | no |  |  |
| journal_id | char(36) | yes | NULL |  |
| status | varchar(12) | no | 'SUBMITTED' |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_ecl_run_entity` (entity_id); `fk_ecl_run_tenant` (tenant_id).

Checks: `chk_ecl_status`: `status` in ('SUBMITTED','POSTED','REJECTED','VOID').

### email_delivery_logs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | yes | NULL | MUL |
| recipient_email | varchar(190) | no |  | MUL |
| template_code | varchar(64) | no |  |  |
| subject | varchar(255) | no |  |  |
| status | enum('QUEUED','SENT','FAILED','BOUNCED') | no | 'SENT' |  |
| error_message | varchar(500) | yes | NULL |  |
| provider_code | varchar(32) | no |  |  |
| sent_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: `idx_email_recipient` (recipient_email); `idx_email_tenant` (tenant_id).

### email_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(64) | no |  | PRI |
| subject | varchar(255) | no |  |  |
| html_body | longtext | no |  |  |
| variables_json | text | no |  |  |
| updated_at | datetime(3) | no |  |  |

Primary key: `code`.

### employees

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| email | varchar(190) | yes | NULL |  |
| structure_id | char(36) | no |  | MUL |
| hire_date | date | no |  |  |
| termination_date | date | yes | NULL |  |
| status | varchar(16) | no | 'ACTIVE' | MUL |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `status` → `employee_statuses.code`; `structure_id` → `salary_structures.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_employee_status` (status); `fk_employee_structure` (structure_id); `fk_employee_tenant` (tenant_id); unique `uq_employee` (entity_id,code).

### employee_salary_items

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| employee_id | char(36) | no |  | PRI |
| component_id | char(36) | no |  | PRI |
| amount | decimal(19,4) | no |  |  |

Foreign keys: `component_id` → `salary_components.id`; `employee_id` → `employees.id`.

Primary key: `employee_id,component_id`. Indexes: `fk_item_component` (component_id).

Checks: `chk_salary_item`: `amount` >= 0.

### employee_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| in_regular_runs | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### entity_financial_assumptions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | yes | NULL |  |
| entity_id | char(36) | no |  | PRI |
| share_price | decimal(19,6) | yes | NULL |  |
| shares_outstanding | decimal(19,4) | yes | NULL |  |
| risk_free_rate | decimal(9,6) | yes | NULL |  |
| equity_beta | decimal(9,4) | yes | NULL |  |
| equity_risk_premium | decimal(9,6) | yes | NULL |  |
| terminal_growth_rate | decimal(9,6) | yes | NULL |  |
| forecast_da_rate | decimal(9,6) | yes | NULL |  |
| scheduled_ltd_repayment | decimal(19,4) | yes | NULL |  |
| dividend_payout_ratio | decimal(9,6) | yes | NULL |  |
| revenue_growth_y1 | decimal(9,6) | yes | NULL |  |
| growth_fade_pp | decimal(9,6) | yes | NULL |  |
| capex_pct_revenue | decimal(9,6) | yes | NULL |  |
| sti_market_yield | decimal(9,6) | yes | NULL |  |
| min_operating_cash_days | decimal(9,2) | yes | NULL |  |
| audit_materiality_pct | decimal(9,6) | yes | NULL |  |
| days_in_year | smallint(6) | no | 365 |  |
| ratio_basis | varchar(16) | no | 'average' |  |
| score_convention | varchar(16) | no | 'strict' |  |
| reporting_currency | varchar(8) | yes | NULL |  |
| reporting_scale | varchar(16) | no | 'UNITS' |  |
| assumption_version | int(11) | no | 1 |  |
| effective_period_id | char(36) | yes | NULL |  |
| assumption_source | varchar(32) | no | 'USER' |  |
| validation_status | varchar(16) | no | 'VALID' |  |
| updated_by | char(36) | yes | NULL |  |
| created_at | datetime(3) | no | current_timestamp(3) |  |
| updated_at | datetime(3) | no | current_timestamp(3) |  |

Foreign keys: `entity_id` → `legal_entities.id`.

Primary key: `entity_id`.

Checks: `chk_assump_ratio_basis`: `ratio_basis` in ('average','closing'); `chk_assump_score_conv`: `score_convention` in ('strict','workbook').

### entity_financial_assumption_history

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| assumption_version | int(11) | no |  |  |
| changed_fields_json | longtext | no |  |  |
| snapshot_json | longtext | no |  |  |
| assumption_source | varchar(32) | no | 'USER' |  |
| validation_status | varchar(16) | no | 'VALID' |  |
| changed_by | char(36) | yes | NULL |  |
| changed_at | datetime(3) | no | current_timestamp(3) |  |

Foreign keys: `entity_id` → `legal_entities.id`.

Primary key: `id`. Indexes: `fk_efah_entity` (entity_id); `idx_efah_entity` (tenant_id,entity_id,assumption_version).

Checks: `changed_fields_json`: json_valid(`changed_fields_json`); `snapshot_json`: json_valid(`snapshot_json`).

### entity_kpi_targets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| kpi_key | varchar(48) | no |  |  |
| label | varchar(96) | no |  |  |
| target_value | decimal(19,6) | no |  |  |
| tolerance_pct | decimal(9,4) | no | 10.0000 |  |
| direction | varchar(8) | no | 'HIGHER' |  |
| unit_code | varchar(16) | no | 'PERCENT' |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no | 1 |  |
| updated_by | char(36) | yes | NULL |  |
| updated_at | datetime(3) | no | current_timestamp(3) |  |

Foreign keys: `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_kpi_target_tenant` (tenant_id); unique `uq_kpi_target` (entity_id,kpi_key).

Checks: `chk_kpi_target_dir`: `direction` in ('HIGHER','LOWER').

### exchange_rates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| from_currency | char(3) | no |  | MUL |
| to_currency | char(3) | no |  | MUL |
| rate_date | date | no |  |  |
| rate | decimal(19,10) | no |  |  |
| source | varchar(64) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `from_currency` → `currencies.code`; `tenant_id` → `tenants.id`; `to_currency` → `currencies.code`.

Primary key: `id`. Indexes: `fk_rate_from` (from_currency); `fk_rate_to` (to_currency); unique `uq_rate` (tenant_id,from_currency,to_currency,rate_date).

Checks: `chk_rate_pair`: `from_currency` <> `to_currency`; `chk_rate_positive`: `rate` > 0.

### expense_categories

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(96) | no |  |  |
| account_id | char(36) | no |  | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `account_id` → `accounts.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_expcat_account` (account_id); unique `uq_expense_category` (tenant_id,code).

### expense_category_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| name | varchar(96) | no |  |  |
| account_code | varchar(32) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### expense_claims

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| employee_id | char(36) | no |  | MUL |
| number | varchar(32) | yes | NULL |  |
| claim_date | date | no |  |  |
| purpose | varchar(255) | no |  |  |
| currency | char(3) | no |  | MUL |
| exchange_rate | decimal(19,10) | no | 1.0000000000 |  |
| total | decimal(19,4) | no | 0.0000 |  |
| base_total | decimal(19,4) | no | 0.0000 |  |
| status | varchar(16) | no | 'DRAFT' |  |
| journal_id | char(36) | yes | NULL | MUL |
| payment_journal_id | char(36) | yes | NULL | MUL |
| bank_account_id | char(36) | yes | NULL | MUL |
| created_at | datetime(3) | no |  |  |

Foreign keys: `bank_account_id` → `bank_accounts.id`; `currency` → `currencies.code`; `employee_id` → `users.id`; `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `payment_journal_id` → `journals.id`.

Primary key: `id`. Indexes: `fk_claim_bank` (bank_account_id); `fk_claim_currency` (currency); `fk_claim_journal` (journal_id); `fk_claim_payment` (payment_journal_id); `idx_claim` (tenant_id,entity_id,status); `idx_claim_employee` (employee_id,status); unique `uq_claim_number` (entity_id,number).

Checks: `chk_claim_status`: `status` in ('DRAFT','SUBMITTED','APPROVED','REJECTED','PAYING','PAID','VOID').

### expense_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| claim_id | char(36) | no |  | MUL |
| line_no | int(11) | no |  |  |
| category_id | char(36) | no |  | MUL |
| expense_date | date | no |  |  |
| merchant | varchar(120) | no |  | MUL |
| description | varchar(255) | yes | NULL |  |
| amount | decimal(19,4) | no |  |  |
| receipt_reference | varchar(96) | yes | NULL |  |
| justification | varchar(255) | yes | NULL |  |

Foreign keys: `category_id` → `expense_categories.id`; `claim_id` → `expense_claims.id`.

Primary key: `id`. Indexes: `fk_expline_category` (category_id); `idx_expline_dup` (merchant,expense_date,amount); unique `uq_expense_line` (claim_id,line_no).

Checks: `chk_expense_amount`: `amount` > 0.

### expense_line_dimensions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| line_id | char(36) | no |  | PRI |
| dimension_id | char(36) | no |  | PRI |

Foreign keys: `dimension_id` → `dimensions.id`; `line_id` → `expense_lines.id`.

Primary key: `line_id,dimension_id`. Indexes: `fk_eld_dimension` (dimension_id).

### expense_policies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| category_id | char(36) | no |  | PRI |
| entity_id | char(36) | no |  | PRI |
| limit_amount | decimal(19,4) | yes | NULL |  |
| receipt_required_above | decimal(19,4) | yes | NULL |  |

Foreign keys: `category_id` → `expense_categories.id`; `entity_id` → `legal_entities.id`.

Primary key: `category_id,entity_id`. Indexes: `fk_policy_entity` (entity_id).

### facility_rate_changes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| facility_id | char(36) | no |  | MUL |
| old_rate | decimal(9,6) | no |  |  |
| new_rate | decimal(9,6) | no |  |  |
| effective_note | varchar(255) | no |  |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `facility_id` → `debt_facilities.id`.

Primary key: `id`. Indexes: `fk_rate_change_facility` (facility_id).

### facility_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### figure_bases

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| description | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### finance_models

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| deal_id | char(36) | yes | NULL | MUL |
| kind_code | varchar(32) | no |  | MUL |
| name | varchar(160) | no |  |  |
| blend_weight | decimal(7,4) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `deal_id` → `deals.id`; `entity_id` → `legal_entities.id`; `kind_code` → `model_kinds.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_model_kind` (kind_code); `fk_model_tenant` (tenant_id); `idx_model_entity` (entity_id,kind_code); `ix_model_deal` (deal_id,kind_code); unique `uq_model_name` (entity_id,kind_code,name).

### finance_model_versions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| model_id | char(36) | no |  | PRI |
| version_no | int(11) | no |  | PRI |
| assumptions | longtext | no |  |  |
| result | longtext | no |  |  |
| note | varchar(255) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `model_id` → `finance_models.id`.

Primary key: `model_id,version_no`.

### finance_summary_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| measure | varchar(48) | no |  | PRI |
| label | varchar(96) | no |  |  |
| sort_order | int(11) | no |  |  |
| rise_is_good | tinyint(1) | yes | NULL |  |

Primary key: `measure`.

### financial_calculation_results

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| run_id | char(36) | no |  | MUL |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  |  |
| period_id | char(36) | no |  |  |
| formula_id | varchar(32) | no |  |  |
| formula_version | int(11) | no |  |  |
| metric_key | varchar(64) | no |  |  |
| basis | varchar(24) | no |  |  |
| currency | varchar(8) | no |  |  |
| result_value | decimal(24,6) | yes | NULL |  |
| result_text | varchar(64) | yes | NULL |  |
| status | varchar(24) | no |  |  |
| calculation_status | varchar(16) | yes | NULL |  |
| explanation_json | text | yes | NULL |  |
| inputs_json | longtext | no |  |  |
| source_references_json | longtext | no |  |  |
| missing_dependencies_json | longtext | no |  |  |
| intermediate_json | longtext | no |  |  |
| calculated_at | datetime(3) | no | current_timestamp(3) |  |

Foreign keys: `run_id` → `financial_calculation_runs.id`.

Primary key: `id`. Indexes: `idx_fcr_res_lookup` (tenant_id,entity_id,period_id,formula_id,calculated_at); `idx_fcr_res_run` (run_id,formula_id).

Checks: `inputs_json`: json_valid(`inputs_json`); `intermediate_json`: json_valid(`intermediate_json`); `missing_dependencies_json`: json_valid(`missing_dependencies_json`); `source_references_json`: json_valid(`source_references_json`).

### financial_calculation_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| trigger_event | varchar(48) | no |  |  |
| trigger_target | varchar(128) | yes | NULL |  |
| scope_formula_ids_json | longtext | no |  |  |
| dag_levels_json | longtext | no |  |  |
| currency | varchar(8) | no |  |  |
| basis | varchar(16) | no |  |  |
| assumptions_version | int(11) | yes | NULL |  |
| status | varchar(24) | no |  |  |
| started_at | datetime(3) | no | current_timestamp(3) |  |
| completed_at | datetime(3) | yes | NULL |  |
| triggered_by | char(36) | yes | NULL |  |

Foreign keys: `entity_id` → `legal_entities.id`; `period_id` → `accounting_periods.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_fcr_entity` (entity_id); `fk_fcr_period` (period_id); `idx_fcr_entity_period` (tenant_id,entity_id,period_id,started_at).

Checks: `dag_levels_json`: json_valid(`dag_levels_json`); `scope_formula_ids_json`: json_valid(`scope_formula_ids_json`).

### financial_formula_conflicts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | int(11) | no |  | PRI |
| formula_id | varchar(32) | no |  |  |
| worksheet | varchar(48) | no |  |  |
| cell_ref | varchar(32) | no |  |  |
| workbook_formula | varchar(255) | no |  |  |
| expected_fy15_value | varchar(48) | no |  |  |
| resolved_definition | varchar(255) | no |  |  |
| resolution_rationale | varchar(500) | no |  |  |
| status | varchar(24) | no | 'RESOLVED' |  |

Primary key: `id`.

### financial_formula_definitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| formula_id | varchar(32) | no |  | PRI |
| metric_key | varchar(64) | no |  | MUL |
| name | varchar(128) | no |  |  |
| module_code | varchar(32) | no |  | MUL |
| schedule_ref | varchar(64) | no |  |  |
| dag_level | smallint(6) | no | 0 |  |
| description | varchar(500) | no |  |  |
| formula_expression | varchar(400) | no |  |  |
| expression_spec_json | longtext | no |  |  |
| dependencies_json | longtext | no |  |  |
| basis_mode | varchar(24) | no | 'CLOSING' |  |
| currency_treatment | varchar(24) | no | 'FUNCTIONAL' |  |
| unit_code | varchar(16) | yes | NULL |  |
| period_applicability | varchar(24) | no | 'ALL' |  |
| precision_digits | smallint(6) | no | 4 |  |
| rounding_mode | varchar(16) | no | 'HALF_UP' |  |
| missing_input_policy | varchar(24) | no | 'INCOMPLETE' |  |
| zero_denominator_policy | varchar(24) | no | 'NOT_AVAILABLE' |  |
| result_kind | varchar(12) | no | 'DERIVED' |  |
| proxy_note | varchar(400) | yes | NULL |  |
| requires_positive_json | text | yes | NULL |  |
| not_applicable_reason | varchar(255) | yes | NULL |  |
| conflict_note | varchar(500) | yes | NULL |  |
| active_version | int(11) | no | 1 |  |
| is_active | tinyint(1) | no | 1 |  |
| updated_by | char(36) | yes | NULL |  |
| created_at | datetime(3) | no | current_timestamp(3) |  |
| updated_at | datetime(3) | no | current_timestamp(3) |  |

Primary key: `formula_id`. Indexes: `idx_ffd_metric` (metric_key); `idx_ffd_module` (module_code,dag_level).

Checks: `chk_ffd_result_kind`: `result_kind` in ('INPUT','DERIVED','FORECAST','SCENARIO'); `dependencies_json`: json_valid(`dependencies_json`); `expression_spec_json`: json_valid(`expression_spec_json`).

### financial_formula_dependencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| formula_id | varchar(32) | no |  | PRI |
| depends_on_id | varchar(64) | no |  | PRI |
| dependency_type | varchar(24) | no |  |  |

Foreign keys: `formula_id` → `financial_formula_definitions.formula_id`.

Primary key: `formula_id,depends_on_id`. Indexes: `idx_ffdep_upstream` (depends_on_id).

### financial_formula_versions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| formula_id | varchar(32) | no |  | PRI |
| version | int(11) | no |  | PRI |
| name | varchar(128) | no |  |  |
| formula_expression | varchar(400) | no |  |  |
| expression_spec_json | longtext | no |  |  |
| dependencies_json | longtext | no |  |  |
| basis_mode | varchar(24) | no |  |  |
| precision_digits | smallint(6) | no |  |  |
| rounding_mode | varchar(16) | no |  |  |
| change_reason | varchar(255) | yes | NULL |  |
| is_active | tinyint(1) | no | 1 |  |
| effective_from | datetime(3) | no | current_timestamp(3) |  |
| created_by | char(36) | yes | NULL |  |

Foreign keys: `formula_id` → `financial_formula_definitions.formula_id`.

Primary key: `formula_id,version`.

Checks: `dependencies_json`: json_valid(`dependencies_json`); `expression_spec_json`: json_valid(`expression_spec_json`).

### finding_severities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| tone | varchar(16) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### fixed_assets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| class_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| in_service_date | date | no |  |  |
| cost | decimal(19,4) | no |  |  |
| residual_value | decimal(19,4) | no | 0.0000 |  |
| method | varchar(24) | no |  | MUL |
| life_months | int(11) | no |  |  |
| rate_percent | decimal(7,4) | yes | NULL |  |
| total_units | decimal(19,4) | yes | NULL |  |
| opening_accumulated | decimal(19,4) | no | 0.0000 |  |
| opening_months | int(11) | no | 0 |  |
| status | varchar(20) | no | 'PENDING' |  |
| journal_id | char(36) | yes | NULL | MUL |
| disposal_journal_id | char(36) | yes | NULL | MUL |
| disposed_on | date | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `class_id` → `asset_classes.id`; `disposal_journal_id` → `journals.id`; `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `method` → `depreciation_methods.code`.

Primary key: `id`. Indexes: `fk_asset_class` (class_id); `fk_asset_disposal` (disposal_journal_id); `fk_asset_journal` (journal_id); `fk_asset_method` (method); `idx_asset_status` (entity_id,status); `idx_fixed_assets_tenant_id` (tenant_id); unique `uq_asset_code` (entity_id,code).

Checks: `chk_asset_status`: `status` in ('PENDING','ACTIVE','DISPOSAL_PENDING','DISPOSED','REJECTED'); `chk_asset_values`: `cost` > 0 and `residual_value` >= 0 and `residual_value` <= `cost`.

### forecast_sources

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| flow | varchar(3) | no |  |  |
| basis_code | varchar(16) | no |  | MUL |
| note | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `basis_code` → `figure_bases.code`.

Primary key: `code`. Indexes: `fk_source_basis` (basis_code).

### formula_versions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| formula_key | varchar(32) | no |  | PRI |
| version | int(11) | no |  | PRI |
| label | varchar(64) | no |  |  |
| kind | varchar(8) | no |  |  |
| formula | varchar(160) | no |  |  |
| lower_is_better | tinyint(1) | no | 0 |  |
| effective_from | datetime(3) | no |  |  |

Primary key: `formula_key,version`.

### fpa_views

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| description | varchar(160) | no |  |  |
| measures | varchar(255) | no |  |  |
| sections | varchar(255) | no |  |  |
| is_custom | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### fx_monetary_classes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| class_type | varchar(8) | no |  | PRI |
| code | varchar(32) | no |  | PRI |

Primary key: `class_type,code`.

Checks: `chk_fx_class`: `class_type` in ('SUBTYPE','ROLE').

### fx_revaluation_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| run_id | char(36) | no |  | PRI |
| line_no | int(11) | no |  | PRI |
| account_id | char(36) | no |  | MUL |
| posted_account_id | char(36) | no |  | MUL |
| currency | char(3) | no |  |  |
| counterparty_entity_id | char(36) | yes | NULL |  |
| foreign_balance | decimal(19,4) | no |  |  |
| carrying | decimal(19,4) | no |  |  |
| rate | decimal(19,10) | no |  |  |
| revalued | decimal(19,4) | no |  |  |
| adjustment | decimal(19,4) | no |  |  |

Foreign keys: `account_id` → `accounts.id`; `posted_account_id` → `accounts.id`; `run_id` → `fx_revaluation_runs.id`.

Primary key: `run_id,line_no`. Indexes: `fk_fx_line_account` (account_id); `fk_fx_line_posted` (posted_account_id).

### fx_revaluation_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| as_of | date | no |  |  |
| net_gain | decimal(19,4) | no |  |  |
| status | varchar(16) | no | 'SUBMITTED' |  |
| journal_id | char(36) | yes | NULL | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `period_id` → `accounting_periods.id`.

Primary key: `id`. Indexes: `fk_fx_run_entity` (entity_id); `fk_fx_run_journal` (journal_id); `fk_fx_run_period` (period_id); `idx_fx_run` (tenant_id,entity_id,as_of).

Checks: `chk_fx_run_status`: `status` in ('SUBMITTED','POSTED','VOID').

### gateway_country_defaults

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| country_code | char(2) | no |  | PRI |
| gateway_code | varchar(32) | no |  | MUL |

Foreign keys: `gateway_code` → `payment_gateways.code`.

Primary key: `country_code`. Indexes: `fk_gcd_gateway` (gateway_code).

### gateway_currencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| gateway_code | varchar(32) | no |  | PRI |
| currency | char(3) | no |  | PRI |

Foreign keys: `gateway_code` → `payment_gateways.code`.

Primary key: `gateway_code,currency`.

### goods_receipts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| po_id | char(36) | no |  | MUL |
| receipt_date | date | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `po_id` → `purchase_orders.id`.

Primary key: `id`. Indexes: `fk_receipt_po` (po_id).

### goods_receipt_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| receipt_id | char(36) | no |  | PRI |
| po_line_id | char(36) | no |  | PRI |
| quantity | decimal(19,4) | no |  |  |

Foreign keys: `po_line_id` → `purchase_order_lines.id`; `receipt_id` → `goods_receipts.id`.

Primary key: `receipt_id,po_line_id`. Indexes: `fk_receipt_po_line` (po_line_id).

Checks: `chk_receipt_qty`: `quantity` > 0.

### group_members

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| group_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| holder_entity_id | char(36) | yes | NULL | MUL |
| ownership_percent | decimal(9,4) | no |  |  |
| investment_cost | decimal(19,4) | no | 0.0000 |  |
| effective_from | date | no |  |  |
| effective_to | date | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `group_id` → `consolidation_groups.id`; `holder_entity_id` → `legal_entities.id`.

Primary key: `id`. Indexes: `fk_member_entity` (entity_id); `fk_member_holder` (holder_entity_id); `idx_member_group` (tenant_id,group_id); unique `uq_group_member` (group_id,entity_id,effective_from).

Checks: `chk_member_dates`: `effective_to` is null or `effective_to` >= `effective_from`; `chk_member_holder`: `holder_entity_id` is null or `holder_entity_id` <> `entity_id`; `chk_member_percent`: `ownership_percent` > 0 and `ownership_percent` <= 100.

### health_score_bands

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| min_score | decimal(5,2) | no |  |  |
| tone | varchar(16) | no |  |  |

Primary key: `code`.

Checks: `chk_health_tone`: `tone` in ('positive','warning','negative').

### health_score_components

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| metric | varchar(32) | no |  |  |
| good_threshold | decimal(12,4) | no |  |  |
| weak_threshold | decimal(12,4) | no |  |  |
| higher_is_better | tinyint(1) | no |  |  |
| weight | decimal(6,2) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_health_metric`: `metric` in ('current_ratio','quick_ratio','net_margin','gross_margin','ebitda_margin','debt_to_equity','interest_cover','ocf_margin'); `chk_health_thresholds`: `good_threshold` <> `weak_threshold`; `chk_health_weight`: `weight` > 0.

### impersonation_audit_log

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| impersonation_id | char(36) | no |  | MUL |
| operator_id | char(36) | no |  |  |
| tenant_id | char(36) | no |  | MUL |
| action | varchar(128) | no |  |  |
| endpoint | varchar(255) | no |  |  |
| method | varchar(16) | no |  |  |
| details_json | text | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: `idx_impersonation_audit_log_tenant_id` (tenant_id); `idx_imp_audit` (impersonation_id,created_at).

### impersonation_requests

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| operator_id | char(36) | no |  |  |
| operator_name | varchar(160) | no |  |  |
| tenant_id | char(36) | no |  | MUL |
| target_user_id | char(36) | yes | NULL |  |
| reason | varchar(255) | no |  |  |
| scope | enum('READ_ONLY','DIAGNOSTIC_SUPPORT') | no | 'READ_ONLY' |  |
| status | enum('REQUESTED','APPROVED','ACTIVE','EXPIRED','REVOKED') | no | 'ACTIVE' |  |
| token_hash | varchar(64) | no |  | MUL |
| expires_at | datetime(3) | no |  |  |
| created_at | datetime(3) | no |  |  |
| revoked_at | datetime(3) | yes | NULL |  |

Primary key: `id`. Indexes: `idx_imp_tenant` (tenant_id); `idx_imp_token` (token_hash).

### import_batches

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | yes | NULL | MUL |
| kind | varchar(24) | no |  | MUL |
| file_name | varchar(190) | no |  |  |
| status | varchar(16) | no | 'VALIDATED' |  |
| row_count | int(11) | no | 0 |  |
| error_count | int(11) | no | 0 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| committed_at | datetime(3) | yes | NULL |  |

Foreign keys: `kind` → `import_kinds.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_batch_kind` (kind); `idx_batch_tenant` (tenant_id,created_at); `idx_import_batches_entity_id` (entity_id).

Checks: `chk_import_status`: `status` in ('VALIDATED','FAILED','COMMITTED','SUBMITTED','POSTED','REJECTED','REVERSED').

### import_journals

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| journal_id | char(36) | no |  | PRI |
| batch_id | char(36) | no |  | MUL |
| status | varchar(16) | no | 'SUBMITTED' |  |

Foreign keys: `batch_id` → `import_batches.id`.

Primary key: `journal_id`. Indexes: `idx_ij_batch` (batch_id).

Checks: `chk_import_journal`: `status` in ('SUBMITTED','POSTED','REJECTED','REVERSED').

### import_kinds

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| columns_spec | varchar(255) | no |  |  |
| needs_entity | tinyint(1) | no | 0 |  |
| posts_journal | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |
| ledger_code | varchar(8) | yes | NULL |  |
| journal_group_column | varchar(32) | yes | NULL |  |
| single_journal_reference | varchar(64) | yes | NULL |  |
| required_values | varchar(160) | yes | NULL |  |

Primary key: `code`.

### import_rows

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| batch_id | char(36) | no |  | PRI |
| row_no | int(11) | no |  | PRI |
| data | text | no |  |  |
| errors | text | yes | NULL |  |

Foreign keys: `batch_id` → `import_batches.id`.

Primary key: `batch_id,row_no`.

### industries

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(80) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### integration_catalog

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| category | varchar(48) | no |  |  |
| description | varchar(255) | no |  |  |
| detector | varchar(24) | yes | NULL |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### intercompany_transactions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| group_id | char(36) | no |  | MUL |
| number | varchar(32) | no |  |  |
| type_code | varchar(24) | no |  | MUL |
| from_entity_id | char(36) | no |  | MUL |
| to_entity_id | char(36) | no |  | MUL |
| transaction_date | date | no |  |  |
| currency | char(3) | no |  | MUL |
| amount | decimal(19,4) | no |  |  |
| from_rate | decimal(19,10) | no |  |  |
| to_rate | decimal(19,10) | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| narration | varchar(500) | no |  |  |
| status | varchar(16) | no | 'PENDING' |  |
| from_journal_id | char(36) | yes | NULL | MUL |
| to_journal_id | char(36) | yes | NULL | MUL |
| from_posted | tinyint(1) | no | 0 |  |
| to_posted | tinyint(1) | no | 0 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `currency` → `currencies.code`; `from_entity_id` → `legal_entities.id`; `group_id` → `consolidation_groups.id`; `to_entity_id` → `legal_entities.id`; `type_code` → `intercompany_types.code`.

Primary key: `id`. Indexes: `fk_ic_currency` (currency); `fk_ic_from` (from_entity_id); `fk_ic_to` (to_entity_id); `fk_ic_type` (type_code); `idx_ic_from_journal` (from_journal_id); `idx_ic_group` (tenant_id,group_id,transaction_date); `idx_ic_to_journal` (to_journal_id); unique `uq_ic_number` (group_id,number).

Checks: `chk_ic_amount`: `amount` > 0; `chk_ic_pair`: `from_entity_id` <> `to_entity_id`; `chk_ic_status`: `status` in ('PENDING','PART_POSTED','POSTED','REJECTED','ONE_SIDED','PART_REVERSED','REVERSED').

### intercompany_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| balance_kind | varchar(8) | no |  |  |
| from_label | varchar(32) | no |  |  |
| to_label | varchar(32) | no |  |  |
| from_debit_role | varchar(32) | yes | NULL |  |
| from_credit_role | varchar(32) | yes | NULL |  |
| to_debit_role | varchar(32) | yes | NULL |  |
| to_credit_role | varchar(32) | yes | NULL |  |
| from_account_hint | varchar(64) | no |  |  |
| to_account_hint | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_ic_kind`: `balance_kind` in ('TRADE','LOAN').

### investment_holdings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| type_code | varchar(24) | no |  | MUL |
| cost | decimal(19,4) | no |  |  |
| purchase_date | date | no |  |  |
| maturity_date | date | yes | NULL |  |
| rate_percent | decimal(9,6) | yes | NULL |  |
| market_value | decimal(19,4) | yes | NULL |  |
| market_value_date | date | yes | NULL |  |
| market_value_source | varchar(160) | yes | NULL |  |
| account_id | char(36) | no |  | MUL |
| bank_account_id | char(36) | yes | NULL | MUL |
| journal_id | char(36) | yes | NULL | MUL |
| status | varchar(16) | no | 'ACTIVE' |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `account_id` → `accounts.id`; `bank_account_id` → `bank_accounts.id`; `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `tenant_id` → `tenants.id`; `type_code` → `investment_types.code`.

Primary key: `id`. Indexes: `fk_holding_account` (account_id); `fk_holding_bank` (bank_account_id); `fk_holding_journal` (journal_id); `fk_holding_tenant` (tenant_id); `fk_holding_type` (type_code); unique `uq_holding` (entity_id,code).

Checks: `chk_holding_status`: `status` in ('PENDING','ACTIVE','REJECTED','VOID').

### investment_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### invitations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| email | varchar(190) | no |  |  |
| name | varchar(160) | no |  |  |
| roles | varchar(500) | no |  |  |
| all_entities | tinyint(1) | no | 1 |  |
| entity_ids | text | no |  |  |
| token_hash | char(64) | no |  | UNI |
| expires_at | datetime(3) | no |  |  |
| accepted_at | datetime(3) | yes | NULL |  |
| revoked_at | datetime(3) | yes | NULL |  |
| accepted_user_id | char(36) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| company_roles | text | yes | NULL |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `idx_invitation_tenant` (tenant_id,created_at); unique `token_hash` (token_hash).

### invoice_tax_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| country_code | char(2) | yes | NULL | UNI |
| label | varchar(64) | no |  |  |
| rate_percent | decimal(7,4) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: unique `uq_tax_rule_country` (country_code).

Checks: `chk_tax_rule_rate`: `rate_percent` >= 0.

### items

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| sku | varchar(48) | no |  |  |
| name | varchar(160) | no |  |  |
| unit | varchar(16) | no | 'each' |  |
| item_type | varchar(16) | no |  | MUL |
| costing_method | varchar(24) | no |  | MUL |
| inventory_account_id | char(36) | no |  | MUL |
| cogs_account_id | char(36) | no |  | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `cogs_account_id` → `accounts.id`; `costing_method` → `costing_methods.code`; `inventory_account_id` → `accounts.id`; `item_type` → `item_types.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_item_cogs` (cogs_account_id); `fk_item_inventory` (inventory_account_id); `fk_item_method` (costing_method); `fk_item_type` (item_type); unique `uq_item` (tenant_id,sku).

### item_entity_values

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| item_id | char(36) | no |  | PRI |
| entity_id | char(36) | no |  | PRI |
| net_realisable_value | decimal(19,4) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `item_id` → `items.id`.

Primary key: `item_id,entity_id`. Indexes: `fk_iev_entity` (entity_id).

### item_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### job_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| job_code | varchar(32) | no |  | MUL |
| tenant_id | char(36) | yes | NULL | MUL |
| started_at | datetime(3) | no |  |  |
| finished_at | datetime(3) | yes | NULL |  |
| status | varchar(12) | no |  |  |
| summary | varchar(255) | yes | NULL |  |

Foreign keys: `job_code` → `scheduled_jobs.code`.

Primary key: `id`. Indexes: `fk_job_run` (job_code); `idx_job_runs` (tenant_id,started_at).

### journals

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| number | varchar(32) | yes | NULL |  |
| journal_date | date | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| narration | varchar(500) | no |  |  |
| source | varchar(16) | no | 'MANUAL' |  |
| status | varchar(20) | no | 'DRAFT' |  |
| created_by | char(36) | no |  |  |
| submitted_by | char(36) | yes | NULL |  |
| approved_by | char(36) | yes | NULL |  |
| rejected_by | char(36) | yes | NULL |  |
| rejection_reason | varchar(500) | yes | NULL |  |
| posted_by | char(36) | yes | NULL |  |
| posted_at | datetime(3) | yes | NULL |  |
| reversal_of_id | char(36) | yes | NULL |  |
| reversed_by_id | char(36) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `period_id` → `accounting_periods.id`.

Primary key: `id`. Indexes: `fk_journal_period` (period_id); `idx_journal_lookup` (tenant_id,entity_id,status,journal_date); unique `uq_journal_number` (entity_id,number).

Checks: `chk_journal_status`: `status` in ('DRAFT','PENDING_APPROVAL','APPROVED','POSTED','REJECTED','REVERSED'); `chk_maker_checker`: `approved_by` is null or `approved_by` <> `created_by`.

### journal_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| journal_id | char(36) | no |  | MUL |
| line_no | int(11) | no |  |  |
| account_id | char(36) | no |  | MUL |
| description | varchar(255) | yes | NULL |  |
| txn_currency | char(3) | no |  | MUL |
| txn_debit | decimal(19,4) | no | 0.0000 |  |
| txn_credit | decimal(19,4) | no | 0.0000 |  |
| exchange_rate | decimal(19,10) | no | 1.0000000000 |  |
| base_debit | decimal(19,4) | no | 0.0000 |  |
| base_credit | decimal(19,4) | no | 0.0000 |  |

Foreign keys: `account_id` → `accounts.id`; `journal_id` → `journals.id`; `txn_currency` → `currencies.code`.

Primary key: `id`. Indexes: `fk_line_account` (account_id); `fk_line_currency` (txn_currency); `idx_line_account` (tenant_id,account_id); unique `uq_line` (journal_id,line_no).

### journal_line_dimensions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| line_id | char(36) | no |  | PRI |
| dimension_id | char(36) | no |  | PRI |

Foreign keys: `dimension_id` → `dimensions.id`; `line_id` → `journal_lines.id`.

Primary key: `line_id,dimension_id`. Indexes: `idx_ld_dimension` (dimension_id).

### journal_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| name | varchar(160) | no |  |  |
| narration | varchar(255) | no |  |  |
| frequency_code | varchar(16) | no |  | MUL |
| next_run_on | date | no |  |  |
| ends_on | date | yes | NULL |  |
| lines_json | longtext | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `frequency_code` → `payment_frequencies.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_template_frequency` (frequency_code); `fk_template_tenant` (tenant_id); unique `uq_journal_template` (entity_id,name).

### jurisdictions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | char(2) | no |  | PRI |
| name | varchar(96) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| record_retention_years | smallint(6) | yes | NULL |  |

Primary key: `code`.

### kpi_definitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| kpi_key | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| kind | varchar(8) | no |  |  |
| formula | varchar(160) | no |  |  |
| lower_is_better | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `kpi_key`.

Checks: `chk_kpi_kind`: `kind` in ('amount','ratio').

### legal_entities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| name | varchar(160) | no |  |  |
| legal_name | varchar(200) | yes | NULL |  |
| registration_number | varchar(64) | yes | NULL |  |
| company_type_code | varchar(24) | yes | NULL | MUL |
| industry_code | varchar(24) | yes | NULL | MUL |
| jurisdiction_code | char(2) | no |  | MUL |
| functional_currency | char(3) | no |  | MUL |
| fiscal_year_start_month | tinyint(4) | no |  |  |
| standard_code | varchar(16) | no |  | MUL |
| next_journal_number | bigint(20) | no | 1 |  |
| created_at | datetime(3) | no |  |  |
| address_line | varchar(255) | yes | NULL |  |
| city | varchar(96) | yes | NULL |  |
| postal_code | varchar(24) | yes | NULL |  |
| contact_email | varchar(190) | yes | NULL |  |
| contact_phone | varchar(40) | yes | NULL |  |
| time_zone | varchar(64) | yes | NULL |  |
| status_code | varchar(16) | no | 'ACTIVE' | MUL |
| archived_at | datetime(3) | yes | NULL |  |
| archived_by | char(36) | yes | NULL |  |
| legal_hold | tinyint(1) | no | 0 |  |
| legal_hold_reason | varchar(500) | yes | NULL |  |
| updated_at | datetime(3) | yes | NULL |  |

Foreign keys: `company_type_code` → `company_types.code`; `functional_currency` → `currencies.code`; `industry_code` → `industries.code`; `jurisdiction_code` → `jurisdictions.code`; `standard_code` → `accounting_standards.code`; `status_code` → `company_statuses.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_entity_company_type` (company_type_code); `fk_entity_currency` (functional_currency); `fk_entity_industry` (industry_code); `fk_entity_jurisdiction` (jurisdiction_code); `fk_entity_standard` (standard_code); `fk_entity_status` (status_code); `idx_entity_tenant` (tenant_id); unique `uq_entity_registration` (tenant_id,jurisdiction_code,registration_number).

Checks: `chk_entity_fy`: `fiscal_year_start_month` between 1 and 12.

### liquidity_scenarios

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| code | varchar(24) | no |  |  |
| name | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| ar_delay_days | int(11) | no | 0 |  |
| ar_haircut_pct | decimal(7,4) | no | 0.0000 |  |
| ap_accelerate_days | int(11) | no | 0 |  |
| inflow_haircut_pct | decimal(7,4) | no | 0.0000 |  |
| outflow_uplift_pct | decimal(7,4) | no | 0.0000 |  |
| facility_drawable_pct | decimal(7,4) | no | 100.0000 |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: unique `uq_scenario` (tenant_id,code).

Checks: `chk_scenario_days`: `ar_delay_days` >= 0 and `ap_accelerate_days` >= 0.

### liquidity_scenario_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| name | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| ar_delay_days | int(11) | no | 0 |  |
| ar_haircut_pct | decimal(7,4) | no | 0.0000 |  |
| ap_accelerate_days | int(11) | no | 0 |  |
| inflow_haircut_pct | decimal(7,4) | no | 0.0000 |  |
| outflow_uplift_pct | decimal(7,4) | no | 0.0000 |  |
| facility_drawable_pct | decimal(7,4) | no | 100.0000 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### loan_schedule_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| facility_id | char(36) | no |  | PRI |
| line_no | int(11) | no |  | PRI |
| due_date | date | no |  |  |
| opening_balance | decimal(19,4) | no |  |  |
| principal | decimal(19,4) | no |  |  |
| interest | decimal(19,4) | no |  |  |
| payment | decimal(19,4) | no |  |  |
| closing_balance | decimal(19,4) | no |  |  |

Foreign keys: `facility_id` → `debt_facilities.id`.

Primary key: `facility_id,line_no`.

### login_failures

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| login_key | varchar(190) | no |  | PRI |
| failures | int(11) | no | 0 |  |
| locked_until | datetime(3) | yes | NULL |  |

Primary key: `login_key`.

### mapping_methods

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| confidence | varchar(8) | no |  |  |
| needs_review | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_mapping_confidence`: `confidence` in ('HIGH','MEDIUM','LOW').

### market_prices

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| connection_id | char(36) | yes | NULL | MUL |
| symbol | varchar(32) | no |  |  |
| price_date | date | no |  |  |
| close | decimal(19,6) | no |  |  |
| currency | char(3) | yes | NULL | MUL |
| source | varchar(96) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `connection_id` → `connections.id`; `currency` → `currencies.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_price_connection` (connection_id); `fk_price_currency` (currency); unique `uq_market_price` (tenant_id,symbol,price_date,source).

### master_definitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| table_name | varchar(64) | no |  | PRI |
| group_code | varchar(32) | no |  | MUL |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| mode | varchar(8) | no | 'FULL' |  |
| locked_columns | varchar(512) | no | '' |  |
| sort_order | int(11) | no | 100 |  |

Foreign keys: `group_code` → `master_groups.code`.

Primary key: `table_name`. Indexes: `fk_master_group` (group_code).

Checks: `chk_master_mode`: `mode` in ('FULL','EDIT','READ').

### master_groups

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### maturity_buckets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| sort_order | int(11) | no |  | PRI |
| label | varchar(32) | no |  |  |
| from_days | int(11) | no |  |  |
| to_days | int(11) | yes | NULL |  |

Primary key: `sort_order`.

### mfa_challenges

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| user_id | char(36) | no |  | MUL |
| token_hash | char(64) | no |  | UNI |
| expires_at | datetime(3) | no |  |  |
| consumed_at | datetime(3) | yes | NULL |  |
| attempts | int(11) | no | 0 |  |

Foreign keys: `user_id` → `users.id`.

Primary key: `id`. Indexes: `fk_challenge_user` (user_id); unique `token_hash` (token_hash).

### model_kinds

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| engine_code | varchar(32) | no |  |  |
| is_valuation | tinyint(1) | no | 0 |  |
| fields_json | text | no |  |  |
| sort_order | int(11) | no |  |  |
| module_code | varchar(48) | yes | NULL | MUL |
| result_status | varchar(24) | no | 'ESTIMATED' |  |
| result_note | varchar(255) | yes | NULL |  |

Foreign keys: `module_code` → `modules.code`.

Primary key: `code`. Indexes: `fk_model_kind_module` (module_code).

Checks: `chk_model_kind_fields`: json_valid(`fields_json`); `chk_model_kind_result_status`: `result_status` in ('FORECAST','ESTIMATED','CALCULATED').

### modules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(48) | no |  | PRI |
| parent_code | varchar(48) | yes | NULL | MUL |
| label | varchar(64) | no |  |  |
| icon | varchar(32) | yes | NULL |  |
| route | varchar(96) | yes | NULL |  |
| permission_code | varchar(48) | yes | NULL | MUL |
| sort_order | int(11) | no |  |  |
| nav_section | varchar(48) | yes | NULL |  |
| always_included | tinyint(1) | no | 0 |  |
| description | varchar(400) | yes | NULL |  |
| version | varchar(16) | no | '1.0' |  |
| release_state_code | varchar(20) | no | 'PUBLISHED' | MUL |

Foreign keys: `parent_code` → `modules.code`; `permission_code` → `permissions.code`; `release_state_code` → `module_release_states.code`.

Primary key: `code`. Indexes: `fk_module_permission` (permission_code); `fk_module_release_state` (release_state_code); `idx_module_parent` (parent_code,sort_order).

### module_api_prefixes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| path_prefix | varchar(64) | no |  | PRI |
| module_code | varchar(48) | no |  | PRI |

Foreign keys: `module_code` → `modules.code`.

Primary key: `path_prefix,module_code`. Indexes: `fk_prefix_module` (module_code).

### module_capabilities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(64) | no |  | PRI |
| module_code | varchar(48) | no |  | MUL |
| label | varchar(96) | no |  |  |
| description | varchar(400) | no |  |  |
| release_state_code | varchar(20) | no | 'PUBLISHED' | MUL |
| sort_order | int(11) | no |  |  |

Foreign keys: `module_code` → `modules.code`; `release_state_code` → `module_release_states.code`.

Primary key: `code`. Indexes: `fk_capability_module` (module_code); `fk_capability_release` (release_state_code).

### module_dependencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| module_code | varchar(48) | no |  | PRI |
| depends_on_code | varchar(48) | no |  | PRI |

Foreign keys: `depends_on_code` → `modules.code`; `module_code` → `modules.code`.

Primary key: `module_code,depends_on_code`. Indexes: `fk_dep_on` (depends_on_code).

Checks: `chk_dep_self`: `module_code` <> `depends_on_code`.

### module_metrics

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| module_code | varchar(48) | no |  | PRI |
| metric_key | varchar(64) | no |  | PRI |
| sort_order | int(11) | no |  |  |
| lower_is_better | tinyint(1) | no | 0 |  |

Foreign keys: `module_code` → `modules.code`.

Primary key: `module_code,metric_key`.

### module_release_states

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(20) | no |  | PRI |
| label | varchar(48) | no |  |  |
| description | varchar(255) | no |  |  |
| is_customer_available | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### notification_reads

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| item_key | varchar(96) | no |  | PRI |
| read_at | datetime(3) | no |  |  |

Foreign keys: `user_id` → `users.id`.

Primary key: `user_id,item_key`.

### notification_topics

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| default_on | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### observation_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | int(11) | no |  | PRI |
| metric | varchar(32) | no |  |  |
| title | varchar(64) | no |  |  |
| kind | varchar(8) | no |  |  |
| rise_is_bad | tinyint(1) | no | 0 |  |
| threshold_pct | decimal(7,2) | no | 0.00 |  |
| calculation | varchar(160) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `id`.

Checks: `chk_rule_kind`: `kind` in ('CHANGE','NEGATIVE').

### oidc_flows

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| state_hash | char(64) | no |  | PRI |
| provider_id | char(36) | no |  | MUL |
| nonce | varchar(96) | no |  |  |
| code_verifier | varchar(128) | no |  |  |
| browser_hash | char(64) | no |  |  |
| expires_at | datetime(3) | no |  |  |
| consumed_at | datetime(3) | yes | NULL |  |

Foreign keys: `provider_id` → `oidc_providers.id`.

Primary key: `state_hash`. Indexes: `fk_flow_provider` (provider_id).

### oidc_providers

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| name | varchar(96) | no |  |  |
| issuer | varchar(190) | no |  |  |
| client_id | varchar(190) | no |  |  |
| client_secret_enc | varchar(512) | no |  |  |
| email_domain | varchar(190) | no |  | UNI |
| scopes | varchar(190) | no | 'openid email profile' |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `idx_oidc_tenant` (tenant_id); unique `uq_oidc_domain` (email_domain).

### operational_events

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| title | varchar(160) | no |  |  |
| occurred_on | date | no |  |  |
| estimated_loss | decimal(19,4) | yes | NULL |  |
| action_taken | varchar(1000) | yes | NULL |  |
| is_open | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_event_entity` (entity_id); `fk_event_tenant` (tenant_id).

### operator_areas

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| description | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### operator_roles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| description | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### operator_role_areas

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| role_code | varchar(32) | no |  | PRI |
| area_code | varchar(32) | no |  | PRI |
| can_manage | tinyint(1) | no | 0 |  |

Foreign keys: `area_code` → `operator_areas.code`; `role_code` → `operator_roles.code`.

Primary key: `role_code,area_code`. Indexes: `fk_ora_area` (area_code).

### operator_sessions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| operator_id | char(36) | no |  | MUL |
| expires_at | datetime(3) | no |  |  |
| revoked_at | datetime(3) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `operator_id` → `platform_operators.id`.

Primary key: `id`. Indexes: `fk_opsession_operator` (operator_id).

### organisation_settings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| legal_name | varchar(160) | yes | NULL |  |
| registration_number | varchar(64) | yes | NULL |  |
| address | varchar(500) | yes | NULL |  |
| contact_email | varchar(190) | yes | NULL |  |
| default_locale | varchar(16) | no | 'en' |  |
| default_time_zone | varchar(64) | no | 'UTC' |  |
| mfa_required | tinyint(1) | no | 0 |  |
| billing_country | char(2) | yes | NULL |  |
| updated_at | datetime(3) | no |  |  |
| upload_approval_required | tinyint(1) | no | 0 |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `tenant_id`.

### parties

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| ledger_code | char(2) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| tax_id | varchar(64) | yes | NULL |  |
| email | varchar(190) | yes | NULL |  |
| payment_terms_days | int(11) | no | 30 |  |
| currency | char(3) | no |  | MUL |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `currency` → `currencies.code`; `ledger_code` → `subledgers.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_party_currency` (currency); `fk_party_ledger` (ledger_code); unique `uq_party` (tenant_id,ledger_code,code).

Checks: `chk_party_terms`: `payment_terms_days` >= 0.

### party_credit_limits

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| party_id | char(36) | no |  | PRI |
| entity_id | char(36) | no |  | PRI |
| credit_limit | decimal(19,4) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `party_id` → `parties.id`.

Primary key: `party_id,entity_id`. Indexes: `fk_pcl_entity` (entity_id).

### payments

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| ledger_code | char(2) | no |  | MUL |
| party_id | char(36) | no |  | MUL |
| bank_account_id | char(36) | yes | NULL | MUL |
| number | varchar(32) | yes | NULL |  |
| payment_date | date | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| currency | char(3) | no |  | MUL |
| exchange_rate | decimal(19,10) | no | 1.0000000000 |  |
| amount | decimal(19,4) | no | 0.0000 |  |
| unapplied | decimal(19,4) | no | 0.0000 |  |
| unapplied_base | decimal(19,4) | no | 0.0000 |  |
| control_base | decimal(19,4) | no | 0.0000 |  |
| status | varchar(16) | no | 'DRAFT' |  |
| journal_id | char(36) | yes | NULL | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `bank_account_id` → `bank_accounts.id`; `currency` → `currencies.code`; `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `ledger_code` → `subledgers.code`; `party_id` → `parties.id`.

Primary key: `id`. Indexes: `fk_payment_bank` (bank_account_id); `fk_payment_currency` (currency); `fk_payment_journal` (journal_id); `fk_payment_ledger` (ledger_code); `idx_payments_tenant_id` (tenant_id); `idx_payment_party` (party_id,status); unique `uq_payment_number` (entity_id,ledger_code,number).

Checks: `chk_payment_status`: `status` in ('DRAFT','SUBMITTED','POSTED','REJECTED','VOID').

### payment_allocations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| payment_id | char(36) | no |  | PRI |
| document_id | char(36) | no |  | PRI |
| amount | decimal(19,4) | no |  |  |
| base_amount | decimal(19,4) | no |  |  |

Foreign keys: `document_id` → `documents.id`; `payment_id` → `payments.id`.

Primary key: `payment_id,document_id`. Indexes: `idx_alloc_document` (document_id).

Checks: `chk_allocation_positive`: `amount` > 0.

### payment_checkouts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| plan_code | varchar(32) | no |  |  |
| gateway_code | varchar(32) | no |  |  |
| mode | varchar(8) | no |  |  |
| provider_ref | varchar(96) | yes | NULL |  |
| subtotal | decimal(19,4) | no |  |  |
| tax_label | varchar(64) | yes | NULL |  |
| tax_rate | decimal(7,4) | no | 0.0000 |  |
| tax_amount | decimal(19,4) | no | 0.0000 |  |
| amount | decimal(19,4) | no |  |  |
| amount_minor | varchar(24) | no |  |  |
| currency | char(3) | no |  |  |
| status | varchar(16) | no | 'CREATED' |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| completed_at | datetime(3) | yes | NULL |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `idx_checkout_tenant` (tenant_id,created_at).

Checks: `chk_checkout_status`: `status` in ('CREATED','COMPLETED','FAILED','CANCELLED').

### payment_events

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| gateway_code | varchar(32) | no |  | PRI |
| event_id | varchar(128) | no |  | PRI |
| event_type | varchar(64) | no |  |  |
| outcome | varchar(32) | no |  |  |
| tenant_id | char(36) | yes | NULL | MUL |
| received_at | datetime(3) | no |  |  |

Primary key: `gateway_code,event_id`. Indexes: `idx_payment_events_tenant_id` (tenant_id).

### payment_frequencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| months | int(11) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_frequency_months`: `months` > 0.

### payment_gateways

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| display_name | varchar(96) | no |  |  |
| adapter | varchar(32) | no |  |  |
| mode | varchar(8) | no | 'TEST' |  |
| is_enabled | tinyint(1) | no | 1 |  |
| is_default | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_gateway_mode`: `mode` in ('TEST','LIVE').

### payroll_component_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| needs_expense_account | tinyint(1) | no |  |  |
| needs_liability_account | tinyint(1) | no |  |  |
| prefilled_from_employee | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### payroll_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| number | varchar(32) | yes | NULL |  |
| run_type | varchar(24) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| live_key | varchar(16) | yes | NULL |  |
| employee_id | char(36) | yes | NULL | MUL |
| run_date | date | no |  |  |
| reason | varchar(255) | yes | NULL |  |
| gross | decimal(19,4) | no | 0.0000 |  |
| deductions | decimal(19,4) | no | 0.0000 |  |
| contributions | decimal(19,4) | no | 0.0000 |  |
| net_pay | decimal(19,4) | no | 0.0000 |  |
| status | varchar(16) | no | 'DRAFT' |  |
| journal_id | char(36) | yes | NULL | MUL |
| payment_journal_id | char(36) | yes | NULL | MUL |
| bank_account_id | char(36) | yes | NULL | MUL |
| paid_on | date | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `bank_account_id` → `bank_accounts.id`; `employee_id` → `employees.id`; `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `payment_journal_id` → `journals.id`; `period_id` → `accounting_periods.id`; `run_type` → `payroll_run_types.code`.

Primary key: `id`. Indexes: `fk_payroll_bank` (bank_account_id); `fk_payroll_employee` (employee_id); `fk_payroll_journal` (journal_id); `fk_payroll_payment` (payment_journal_id); `fk_payroll_period` (period_id); `fk_payroll_type` (run_type); `idx_payroll` (tenant_id,entity_id,status); unique `uq_payroll_live` (entity_id,period_id,live_key); unique `uq_payroll_number` (entity_id,number).

Checks: `chk_payroll_status`: `status` in ('DRAFT','SUBMITTED','APPROVED','REJECTED','PAYING','PAID','VOID').

### payroll_run_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| run_id | char(36) | no |  | MUL |
| employee_id | char(36) | no |  | MUL |
| component_id | char(36) | no |  | MUL |
| amount | decimal(19,4) | yes | NULL |  |

Foreign keys: `component_id` → `salary_components.id`; `employee_id` → `employees.id`; `run_id` → `payroll_runs.id`.

Primary key: `id`. Indexes: `fk_payline_component` (component_id); `fk_payline_employee` (employee_id); unique `uq_payroll_line` (run_id,employee_id,component_id).

Checks: `chk_payroll_line`: `amount` is null or `amount` >= 0.

### payroll_run_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### peer_benchmarks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| ratio_key | varchar(40) | no |  | MUL |
| peer_name | varchar(120) | no |  |  |
| period_label | varchar(48) | no |  |  |
| value | decimal(19,6) | no |  |  |
| source_note | varchar(255) | no |  |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `ratio_key` → `ratio_definitions.ratio_key`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_peer_ratio` (ratio_key); `fk_peer_tenant` (tenant_id); `idx_peer_entity` (entity_id,ratio_key).

### permissions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(48) | no |  | PRI |
| description | varchar(160) | no |  |  |
| scope | varchar(16) | no | 'COMPANY' |  |

Primary key: `code`.

Checks: `chk_permission_scope`: `scope` in ('ORGANISATION','COMPANY').

### pitchbooks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| deal_id | char(36) | yes | NULL | MUL |
| title | varchar(160) | no |  |  |
| prepared_for | varchar(160) | yes | NULL |  |
| status | varchar(12) | no | 'DRAFT' |  |
| snapshot | longtext | yes | NULL |  |
| finalised_by | char(36) | yes | NULL |  |
| finalised_at | datetime(3) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `deal_id` → `deals.id`; `entity_id` → `legal_entities.id`; `period_id` → `accounting_periods.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_pitchbook_deal` (deal_id); `fk_pitchbook_period` (period_id); `fk_pitchbook_tenant` (tenant_id); `idx_pitchbook_entity` (entity_id,updated_at).

Checks: `chk_pitchbook_status`: `status` in ('DRAFT','FINAL').

### pitchbook_sections

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| pitchbook_id | char(36) | no |  | MUL |
| sort_order | int(11) | no |  |  |
| type_code | varchar(24) | no |  | MUL |
| heading | varchar(160) | no |  |  |
| model_id | char(36) | yes | NULL | MUL |
| commentary | varchar(4000) | yes | NULL |  |

Foreign keys: `model_id` → `finance_models.id`; `pitchbook_id` → `pitchbooks.id`; `type_code` → `pitchbook_section_types.code`.

Primary key: `id`. Indexes: `fk_section_model` (model_id); `fk_section_type` (type_code); `idx_pitchbook_section` (pitchbook_id,sort_order).

### pitchbook_section_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| needs_model | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plans

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| name | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |
| price | decimal(19,4) | no | 0.0000 |  |
| currency | char(3) | no |  |  |
| billing_period | varchar(16) | no | 'MONTHLY' |  |
| is_sample_price | tinyint(1) | no | 1 |  |
| trial_days | int(11) | no | 0 |  |
| max_users | int(11) | yes | NULL |  |
| max_entities | int(11) | yes | NULL |  |
| max_monthly_journals | int(11) | yes | NULL |  |
| is_default | tinyint(1) | no | 0 |  |
| is_active | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |
| max_connections | int(11) | yes | NULL |  |
| max_monthly_imports | int(11) | yes | NULL |  |
| max_monthly_ai_tokens | int(11) | yes | NULL |  |
| is_recommended | tinyint(1) | no | 0 |  |
| max_monthly_exports | int(11) | yes | NULL |  |

Primary key: `code`.

Checks: `chk_plan_period`: `billing_period` in ('MONTHLY','QUARTERLY','ANNUAL'); `chk_plan_price`: `price` >= 0.

### plan_account_tags

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| account_id | char(36) | no |  | PRI |
| view_code | varchar(16) | no |  | PRI |

Foreign keys: `account_id` → `accounts.id`; `tenant_id` → `tenants.id`; `view_code` → `plan_views.code`.

Primary key: `tenant_id,account_id,view_code`. Indexes: `fk_plan_tag_account` (account_id); `fk_plan_tag_view` (view_code).

### plan_account_tag_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| account_code | varchar(32) | no |  | PRI |
| view_code | varchar(16) | no |  | PRI |

Foreign keys: `view_code` → `plan_views.code`.

Primary key: `account_code,view_code`. Indexes: `fk_plan_tag_template_view` (view_code).

### plan_assumptions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| version_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(120) | no |  |  |
| unit | varchar(24) | yes | NULL |  |
| value | decimal(24,8) | no |  |  |
| basis | varchar(255) | yes | NULL |  |

Foreign keys: `version_id` → `plan_versions.id`.

Primary key: `id`. Indexes: unique `uq_plan_assumption` (version_id,code).

### plan_assumption_values

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| assumption_id | char(36) | no |  | PRI |
| period_start | date | no |  | PRI |
| value | decimal(24,8) | no |  |  |

Foreign keys: `assumption_id` → `plan_assumptions.id`.

Primary key: `assumption_id,period_start`.

### plan_capabilities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| plan_code | varchar(32) | no |  | PRI |
| capability_code | varchar(64) | no |  | PRI |

Foreign keys: `capability_code` → `module_capabilities.code`; `plan_code` → `plans.code`.

Primary key: `plan_code,capability_code`. Indexes: `fk_plan_capability` (capability_code).

### plan_change_requests

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| from_plan | varchar(32) | no |  |  |
| to_plan | varchar(32) | no |  | MUL |
| note | varchar(255) | yes | NULL |  |
| status | varchar(16) | no | 'PENDING' | MUL |
| requested_by | char(36) | no |  |  |
| requested_at | datetime(3) | no |  |  |
| decided_by | char(36) | yes | NULL |  |
| decided_at | datetime(3) | yes | NULL |  |
| decision_note | varchar(255) | yes | NULL |  |

Foreign keys: `tenant_id` → `tenants.id`; `to_plan` → `plans.code`.

Primary key: `id`. Indexes: `fk_change_plan` (to_plan); `fk_change_tenant` (tenant_id); `idx_change_status` (status,requested_at).

Checks: `chk_change_status`: `status` in ('PENDING','APPROVED','REJECTED','CANCELLED').

### plan_confidence_levels

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| percent | int(11) | no |  | PRI |
| is_default | tinyint(1) | no | 0 |  |

Primary key: `percent`.

### plan_drivers

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| version_id | char(36) | no |  | MUL |
| name | varchar(120) | no |  |  |
| account_id | char(36) | no |  | MUL |
| dimension_id | char(36) | yes | NULL | MUL |
| formula | varchar(255) | no |  |  |

Foreign keys: `account_id` → `accounts.id`; `dimension_id` → `dimensions.id`; `version_id` → `plan_versions.id`.

Primary key: `id`. Indexes: `fk_plan_driver_account` (account_id); `fk_plan_driver_dimension` (dimension_id); `fk_plan_driver_version` (version_id).

### plan_forecast_methods

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| description | varchar(255) | no |  |  |
| formula | varchar(160) | no |  |  |
| supports_interval | tinyint(1) | no |  |  |
| uses_window | tinyint(1) | no |  |  |
| window_label | varchar(48) | yes | NULL |  |
| default_window | int(11) | yes | NULL |  |
| min_history | int(11) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plan_forecast_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| version_id | char(36) | no |  | MUL |
| method_code | varchar(24) | no |  | MUL |
| window_months | int(11) | yes | NULL |  |
| confidence | int(11) | yes | NULL |  |
| history_from | date | yes | NULL |  |
| history_to | date | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `method_code` → `plan_forecast_methods.code`; `version_id` → `plan_versions.id`.

Primary key: `id`. Indexes: `fk_plan_run_method` (method_code); `fk_plan_run_version` (version_id).

### plan_limit_kinds

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| noun | varchar(64) | no |  |  |
| description | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plan_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| version_id | char(36) | no |  | MUL |
| account_id | char(36) | no |  | MUL |
| dimension_id | char(36) | yes | NULL | MUL |
| dimension_key | char(36) | yes | NULL |  |
| period_start | date | no |  |  |
| amount | decimal(19,4) | no |  |  |
| lower_bound | decimal(19,4) | yes | NULL |  |
| upper_bound | decimal(19,4) | yes | NULL |  |
| source_code | varchar(16) | no | 'MANUAL' | MUL |
| driver_id | char(36) | yes | NULL | MUL |
| run_id | char(36) | yes | NULL | MUL |
| trace | varchar(600) | yes | NULL |  |

Foreign keys: `account_id` → `accounts.id`; `dimension_id` → `dimensions.id`; `driver_id` → `plan_drivers.id`; `run_id` → `plan_forecast_runs.id`; `source_code` → `plan_line_sources.code`; `version_id` → `plan_versions.id`.

Primary key: `id`. Indexes: `fk_plan_line_account` (account_id); `fk_plan_line_dimension` (dimension_id); `fk_plan_line_driver` (driver_id); `fk_plan_line_run` (run_id); `fk_plan_line_source` (source_code); `idx_plan_lines_tenant_id` (tenant_id); `idx_plan_line_period` (version_id,period_start); unique `uq_plan_line` (version_id,account_id,dimension_key,period_start).

Checks: `chk_plan_line_month`: dayofmonth(`period_start`) = 1.

### plan_line_sources

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| is_assumption | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plan_modules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| plan_code | varchar(32) | no |  | PRI |
| module_code | varchar(48) | no |  | PRI |

Foreign keys: `module_code` → `modules.code`; `plan_code` → `plans.code`.

Primary key: `plan_code,module_code`. Indexes: `fk_pm_module` (module_code).

### plan_scenarios

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| base_version_id | char(36) | no |  | MUL |
| type_code | varchar(16) | no |  | MUL |
| name | varchar(120) | no |  |  |
| description | varchar(500) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `base_version_id` → `plan_versions.id`; `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`; `type_code` → `plan_scenario_types.code`.

Primary key: `id`. Indexes: `fk_plan_scenario_tenant` (tenant_id); `fk_plan_scenario_type` (type_code); `fk_plan_scenario_version` (base_version_id); unique `uq_plan_scenario` (entity_id,name).

### plan_scenario_adjustments

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| scenario_id | char(36) | no |  | MUL |
| view_code | varchar(16) | yes | NULL | MUL |
| account_id | char(36) | yes | NULL | MUL |
| percent | decimal(9,4) | no |  |  |
| note | varchar(255) | yes | NULL |  |

Foreign keys: `account_id` → `accounts.id`; `scenario_id` → `plan_scenarios.id`; `view_code` → `plan_views.code`.

Primary key: `id`. Indexes: `fk_plan_adjustment_account` (account_id); `fk_plan_adjustment_scenario` (scenario_id); `fk_plan_adjustment_view` (view_code).

Checks: `chk_plan_adjustment_target`: `view_code` is null <> (`account_id` is null).

### plan_scenario_assumptions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| scenario_id | char(36) | no |  | PRI |
| code | varchar(32) | no |  | PRI |
| value | decimal(24,8) | no |  |  |

Foreign keys: `scenario_id` → `plan_scenarios.id`.

Primary key: `scenario_id,code`.

### plan_scenario_shocks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| scenario_code | varchar(24) | no |  | PRI |
| driver | varchar(32) | no |  | PRI |
| method | varchar(12) | no |  |  |
| value | decimal(14,6) | no |  |  |
| floor_value | decimal(14,6) | yes | NULL |  |
| cap_value | decimal(14,6) | yes | NULL |  |

Foreign keys: `scenario_code` → `plan_scenario_types.code`.

Primary key: `scenario_code,driver`.

Checks: `chk_scenario_shock_method`: `method` in ('ADD','MULTIPLY').

### plan_scenario_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plan_variance_directions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| account_type | varchar(16) | no |  | PRI |
| subtype | varchar(32) | no | '*' | PRI |
| higher_is_favourable | tinyint(1) | no |  |  |

Primary key: `account_type,subtype`.

### plan_versions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| kind | varchar(16) | no |  | MUL |
| plan_year | int(11) | no |  |  |
| version_no | int(11) | no |  |  |
| name | varchar(120) | no |  |  |
| notes | varchar(500) | yes | NULL |  |
| start_month | date | no |  |  |
| months | int(11) | no |  |  |
| is_rolling | tinyint(1) | no | 0 |  |
| based_on_id | char(36) | yes | NULL | MUL |
| status | varchar(16) | no | 'DRAFT' | MUL |
| rejection_reason | varchar(500) | yes | NULL |  |
| created_by | char(36) | no |  |  |
| submitted_by | char(36) | yes | NULL |  |
| submitted_at | datetime(3) | yes | NULL |  |
| approved_by | char(36) | yes | NULL |  |
| approved_at | datetime(3) | yes | NULL |  |
| locked_by | char(36) | yes | NULL |  |
| locked_at | datetime(3) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `based_on_id` → `plan_versions.id`; `entity_id` → `legal_entities.id`; `kind` → `plan_version_kinds.code`; `status` → `plan_version_statuses.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_plan_version_based` (based_on_id); `fk_plan_version_kind` (kind); `fk_plan_version_status` (status); `idx_plan_version_entity` (tenant_id,entity_id,kind,plan_year); unique `uq_plan_version_name` (entity_id,kind,name); unique `uq_plan_version_no` (entity_id,kind,plan_year,version_no).

Checks: `chk_plan_months`: `months` between 1 and 60; `chk_plan_second_person`: `approved_by` is null or `approved_by` <> `created_by` and `approved_by` <> `submitted_by`; `chk_plan_start`: dayofmonth(`start_month`) = 1.

### plan_version_kinds

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| plan_label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plan_version_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| is_editable | tinyint(1) | no |  |  |
| is_final | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plan_views

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| description | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### plan_view_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| view_code | varchar(16) | no |  | PRI |
| match_kind | varchar(16) | no |  | PRI |
| match_value | varchar(32) | no |  | PRI |

Foreign keys: `view_code` → `plan_views.code`.

Primary key: `view_code,match_kind,match_value`.

Checks: `chk_plan_rule_kind`: `match_kind` in ('ACCOUNT_TYPE','SECTION','SUBTYPE','CASH_FLOW_TAG','TAGGED').

### platform_announcements

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| title | varchar(160) | no |  |  |
| body | varchar(1000) | no |  |  |
| severity_code | varchar(16) | no |  | MUL |
| plan_code | varchar(32) | yes | NULL | MUL |
| starts_on | date | no |  |  |
| ends_on | date | yes | NULL |  |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `plan_code` → `plans.code`; `severity_code` → `announcement_severities.code`.

Primary key: `id`. Indexes: `fk_announcement_plan` (plan_code); `fk_announcement_severity` (severity_code).

### platform_audit_log

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| seq | bigint(20) | no |  | PRI |
| operator_id | char(36) | yes | NULL |  |
| operator_name | varchar(160) | no |  |  |
| action | varchar(64) | no |  |  |
| subject_type | varchar(32) | no |  | MUL |
| subject_id | varchar(64) | no |  |  |
| detail | text | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Primary key: `seq`. Indexes: `idx_platform_audit_subject` (subject_type,subject_id).

### platform_email_providers

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| adapter | enum('smtp','sendgrid','ses','resend') | no |  |  |
| host | varchar(255) | yes | NULL |  |
| port | int(11) | no | 587 |  |
| username | varchar(255) | yes | NULL |  |
| password_enc | text | yes | NULL |  |
| from_address | varchar(190) | no | 'support@finai.com' |  |
| from_name | varchar(128) | no | 'FinAI Platform' |  |
| is_enabled | tinyint(1) | no | 1 |  |
| is_default | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`.

### platform_operators

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| email | varchar(190) | no |  | UNI |
| name | varchar(160) | no |  |  |
| password_hash | varchar(255) | no |  |  |
| totp_secret_enc | varchar(255) | no |  |  |
| totp_last_step | bigint(20) | no | 0 |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |
| role_code | varchar(32) | no | 'SUPER_ADMIN' | MUL |

Foreign keys: `role_code` → `operator_roles.code`.

Primary key: `id`. Indexes: unique `email` (email); `fk_operator_role` (role_code).

### platform_sequences

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| sequence_key | varchar(32) | no |  | PRI |
| next_value | bigint(20) | no |  |  |

Primary key: `sequence_key`.

### platform_settings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| setting_key | varchar(48) | no |  | PRI |
| value | varchar(160) | no |  |  |
| description | varchar(160) | no |  |  |

Primary key: `setting_key`.

### projects

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| customer_id | char(36) | yes | NULL | MUL |
| dimension_id | char(36) | no |  | UNI |
| status | varchar(16) | no | 'PLANNED' | MUL |
| start_date | date | no |  |  |
| end_date | date | yes | NULL |  |
| budget_revenue | decimal(19,4) | no | 0.0000 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `customer_id` → `parties.id`; `dimension_id` → `dimensions.id`; `entity_id` → `legal_entities.id`; `status` → `project_statuses.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_project_customer` (customer_id); `fk_project_status` (status); `idx_project_entity` (entity_id,status); unique `uq_project` (tenant_id,code); unique `uq_project_dimension` (dimension_id).

Checks: `chk_project_dates`: `end_date` is null or `end_date` >= `start_date`.

### project_account_classes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| account_id | char(36) | no |  | PRI |
| class_code | varchar(16) | no |  | MUL |

Foreign keys: `account_id` → `accounts.id`; `class_code` → `project_cost_classes.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,account_id`. Indexes: `fk_pac_account` (account_id); `fk_pac_class` (class_code).

### project_account_class_templates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| account_code | varchar(32) | no |  | PRI |
| class_code | varchar(16) | no |  | MUL |

Foreign keys: `class_code` → `project_cost_classes.code`.

Primary key: `account_code`. Indexes: `fk_pact_class` (class_code).

### project_allocations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| type_code | varchar(16) | no |  | MUL |
| number | varchar(32) | yes | NULL |  |
| allocation_date | date | no |  |  |
| narration | varchar(255) | no |  |  |
| total | decimal(19,4) | no |  |  |
| status | varchar(16) | no | 'SUBMITTED' |  |
| journal_id | char(36) | yes | NULL | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `type_code` → `project_allocation_types.code`.

Primary key: `id`. Indexes: `fk_allocation_journal` (journal_id); `fk_allocation_type` (type_code); `idx_allocation` (entity_id,status,allocation_date); `idx_project_allocations_tenant_id` (tenant_id); unique `uq_allocation_number` (entity_id,number).

Checks: `chk_allocation_status`: `status` in ('SUBMITTED','POSTED','REJECTED','VOID').

### project_allocation_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| allocation_id | char(36) | no |  | MUL |
| line_no | int(11) | no |  |  |
| project_id | char(36) | no |  | MUL |
| resource | varchar(120) | yes | NULL |  |
| quantity | decimal(19,4) | yes | NULL |  |
| unit_rate | decimal(19,4) | yes | NULL |  |
| weight | decimal(19,4) | yes | NULL |  |
| amount | decimal(19,4) | no |  |  |

Foreign keys: `allocation_id` → `project_allocations.id`; `project_id` → `projects.id`.

Primary key: `id`. Indexes: `fk_allocline_project` (project_id); unique `uq_allocation_line` (allocation_id,line_no).

Checks: `chk_allocation_amount`: `amount` >= 0.

### project_allocation_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| basis | varchar(16) | no |  |  |
| debit_role | varchar(32) | no |  | MUL |
| credit_role | varchar(32) | no |  | MUL |
| number_prefix | varchar(8) | no |  |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `credit_role` → `control_account_roles.code`; `debit_role` → `control_account_roles.code`.

Primary key: `code`. Indexes: `fk_alloc_credit_role` (credit_role); `fk_alloc_debit_role` (debit_role).

Checks: `chk_alloc_basis`: `basis` in ('QUANTITY_RATE','WEIGHT').

### project_budgets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| project_id | char(36) | no |  | PRI |
| class_code | varchar(16) | no |  | PRI |
| amount | decimal(19,4) | no |  |  |

Foreign keys: `class_code` → `project_cost_classes.code`; `project_id` → `projects.id`.

Primary key: `project_id,class_code`. Indexes: `fk_budget_class` (class_code).

Checks: `chk_budget_amount`: `amount` >= 0.

### project_contracts

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| project_id | char(36) | no |  | UNI |
| reference | varchar(64) | no |  |  |
| contract_value | decimal(19,4) | no |  |  |
| method_code | varchar(16) | no |  | MUL |
| estimated_total_cost | decimal(19,4) | yes | NULL |  |
| revenue_account_id | char(36) | no |  | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `method_code` → `completion_methods.code`; `project_id` → `projects.id`; `revenue_account_id` → `accounts.id`.

Primary key: `id`. Indexes: `fk_contract_entity` (entity_id); `fk_contract_method` (method_code); `fk_contract_revenue` (revenue_account_id); `idx_project_contracts_tenant_id` (tenant_id); unique `uq_contract_project` (project_id).

Checks: `chk_contract_value`: `contract_value` > 0.

### project_cost_classes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| is_direct | tinyint(1) | no |  |  |
| is_default | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### project_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| accepts_postings | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### purchase_bill_links

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| document_id | char(36) | no |  | PRI |
| po_id | char(36) | no |  | MUL |

Foreign keys: `document_id` → `documents.id`; `po_id` → `purchase_orders.id`.

Primary key: `document_id`. Indexes: `fk_bill_link_po` (po_id).

### purchase_orders

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| party_id | char(36) | no |  | MUL |
| number | varchar(32) | yes | NULL |  |
| order_date | date | no |  |  |
| expected_date | date | yes | NULL |  |
| currency | char(3) | no |  | MUL |
| narration | varchar(255) | no |  |  |
| status | varchar(16) | no | 'DRAFT' |  |
| created_by | char(36) | no |  |  |
| submitted_by | char(36) | yes | NULL |  |
| approved_by | char(36) | yes | NULL |  |
| approved_at | datetime(3) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `currency` → `currencies.code`; `entity_id` → `legal_entities.id`; `party_id` → `parties.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_po_currency` (currency); `fk_po_party` (party_id); `fk_po_tenant` (tenant_id); `idx_po_entity` (entity_id,status).

Checks: `chk_po_checker`: `approved_by` is null or `approved_by` <> `created_by`; `chk_po_status`: `status` in ('DRAFT','PENDING_APPROVAL','APPROVED','CLOSED','CANCELLED').

### purchase_order_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| po_id | char(36) | no |  | MUL |
| line_no | int(11) | no |  |  |
| description | varchar(255) | no |  |  |
| account_id | char(36) | no |  | MUL |
| quantity | decimal(19,4) | no |  |  |
| unit_price | decimal(19,4) | no |  |  |

Foreign keys: `account_id` → `accounts.id`; `po_id` → `purchase_orders.id`.

Primary key: `id`. Indexes: `fk_po_line` (po_id); `fk_po_line_account` (account_id).

Checks: `chk_po_line`: `quantity` > 0 and `unit_price` >= 0.

### rate_bases

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### rate_shocks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| sort_order | int(11) | no |  | PRI |
| label | varchar(32) | no |  |  |
| basis_points | int(11) | no |  |  |

Primary key: `sort_order`.

### ratio_categories

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### ratio_compositions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| ratio_key | varchar(40) | no |  | PRI |
| component_key | varchar(40) | no |  | PRI |
| sign | tinyint(4) | no |  |  |

Foreign keys: `component_key` → `ratio_definitions.ratio_key`; `ratio_key` → `ratio_definitions.ratio_key`.

Primary key: `ratio_key,component_key`. Indexes: `fk_composition_component` (component_key).

Checks: `chk_ratio_sign`: `sign` in (1,-1).

### ratio_definitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| ratio_key | varchar(40) | no |  | PRI |
| formula_id | varchar(32) | yes | NULL |  |
| category_code | varchar(24) | no |  | MUL |
| label | varchar(80) | no |  |  |
| formula | varchar(255) | no |  |  |
| numerator_key | varchar(40) | yes | NULL | MUL |
| denominator_key | varchar(40) | yes | NULL | MUL |
| multiplier | decimal(12,4) | no | 1.0000 |  |
| times_days | tinyint(1) | no | 0 |  |
| use_average | tinyint(1) | no | 0 |  |
| positive_denominator | tinyint(1) | no | 0 |  |
| unit_code | varchar(8) | no | 'TIMES' | MUL |
| lower_is_better | tinyint(1) | no | 0 |  |
| review_below | decimal(19,6) | yes | NULL |  |
| review_above | decimal(19,6) | yes | NULL |  |
| notable_change_pct | decimal(7,2) | yes | NULL |  |
| sort_order | int(11) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |

Foreign keys: `category_code` → `ratio_categories.code`; `denominator_key` → `analysis_measures.measure_key`; `numerator_key` → `analysis_measures.measure_key`; `unit_code` → `ratio_units.code`.

Primary key: `ratio_key`. Indexes: `fk_ratio_category` (category_code); `fk_ratio_denominator` (denominator_key); `fk_ratio_numerator` (numerator_key); `fk_ratio_unit` (unit_code).

### ratio_units

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(8) | no |  | PRI |
| label | varchar(24) | no |  |  |
| suffix | varchar(8) | no |  |  |

Primary key: `code`.

### reminder_levels

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| level | int(11) | no |  | PRI |
| label | varchar(64) | no |  |  |
| days_overdue | int(11) | no |  |  |
| letter | text | no |  |  |

Primary key: `level`.

Checks: `chk_reminder_days`: `days_overdue` >= 0.

### repayment_methods

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| has_schedule | tinyint(1) | no | 1 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### reporting_scales

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| divisor | decimal(20,0) | no |  |  |
| suffix | varchar(8) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### report_definitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| name | varchar(120) | no |  |  |
| source_code | varchar(32) | no |  | MUL |
| columns_json | varchar(1000) | no |  |  |
| filter_text | varchar(96) | yes | NULL |  |
| is_template | tinyint(1) | no | 0 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `source_code` → `report_sources.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_definition_source` (source_code); unique `uq_report_name` (tenant_id,name).

### report_packs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| title | varchar(160) | no |  |  |
| status | varchar(16) | no | 'DRAFT' |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| finalised_at | datetime(3) | yes | NULL |  |

Foreign keys: `entity_id` → `legal_entities.id`; `period_id` → `accounting_periods.id`.

Primary key: `id`. Indexes: `fk_pack_entity` (entity_id); `fk_pack_period` (period_id); `idx_pack_entity` (tenant_id,entity_id).

Checks: `chk_pack_status`: `status` in ('DRAFT','FINAL').

### report_pack_sections

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| pack_id | char(36) | no |  | MUL |
| sort_order | int(11) | no |  |  |
| source_code | varchar(32) | no |  | MUL |
| commentary | text | yes | NULL |  |

Foreign keys: `pack_id` → `report_packs.id`; `source_code` → `report_sources.code`.

Primary key: `id`. Indexes: `fk_section_pack` (pack_id); `fk_section_source` (source_code).

### report_schedules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| definition_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| frequency_code | varchar(16) | no |  | MUL |
| recipients | varchar(500) | no |  |  |
| next_run_on | date | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `definition_id` → `report_definitions.id`; `entity_id` → `legal_entities.id`; `frequency_code` → `report_schedule_frequencies.code`.

Primary key: `id`. Indexes: `fk_schedule_definition` (definition_id); `fk_schedule_entity` (entity_id); `fk_schedule_frequency` (frequency_code); `idx_schedule_tenant` (tenant_id).

### report_schedule_frequencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### report_sources

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(64) | no |  |  |
| columns_spec | varchar(255) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### revenue_recognitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| contract_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| live_period_id | char(36) | yes | NULL |  |
| recognised_on | date | no |  |  |
| percent_complete | decimal(9,4) | no |  |  |
| contract_value | decimal(19,4) | no |  |  |
| cumulative_cost | decimal(19,4) | no |  |  |
| estimated_total_cost | decimal(19,4) | yes | NULL |  |
| cumulative_revenue | decimal(19,4) | no |  |  |
| billed_to_date | decimal(19,4) | no |  |  |
| revenue_adjustment | decimal(19,4) | no |  |  |
| contract_asset | decimal(19,4) | no |  |  |
| contract_liability | decimal(19,4) | no |  |  |
| status | varchar(16) | no | 'SUBMITTED' |  |
| journal_id | char(36) | yes | NULL | MUL |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `contract_id` → `project_contracts.id`; `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `period_id` → `accounting_periods.id`.

Primary key: `id`. Indexes: `fk_recognition_journal` (journal_id); `fk_recognition_period` (period_id); `idx_recognition` (entity_id,status,recognised_on); `idx_revenue_recognitions_tenant_id` (tenant_id); unique `uq_recognition_live` (contract_id,live_period_id).

Checks: `chk_recognition_status`: `status` in ('SUBMITTED','POSTED','REJECTED','VOID').

### risks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| title | varchar(160) | no |  |  |
| category_code | varchar(24) | no |  | MUL |
| likelihood | tinyint(4) | no |  |  |
| impact | tinyint(4) | no |  |  |
| owner_name | varchar(160) | yes | NULL |  |
| mitigation | varchar(1000) | yes | NULL |  |
| is_open | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `category_code` → `risk_categories.code`; `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_risk_category` (category_code); `fk_risk_tenant` (tenant_id); unique `uq_risk_code` (entity_id,code).

Checks: `chk_risk_scale`: `likelihood` between 1 and 5 and `impact` between 1 and 5.

### risk_categories

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### risk_ratings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| from_score | int(11) | no |  | PRI |
| to_score | int(11) | no |  |  |
| label | varchar(32) | no |  |  |
| tone | varchar(16) | no |  |  |

Primary key: `from_score`.

Checks: `chk_rating_tone`: `tone` in ('positive','warning','negative').

### roles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| name | varchar(64) | no |  |  |
| description | varchar(160) | no |  |  |

Primary key: `code`.

### role_fpa_views

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| role_code | varchar(32) | no |  | PRI |
| view_code | varchar(24) | no |  | MUL |

Foreign keys: `role_code` → `roles.code`; `view_code` → `fpa_views.code`.

Primary key: `role_code`. Indexes: `fk_rfv_view` (view_code).

### role_kpis

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| role_code | varchar(32) | no |  | PRI |
| kpi_key | varchar(32) | no |  | PRI |

Foreign keys: `kpi_key` → `kpi_definitions.kpi_key`; `role_code` → `roles.code`.

Primary key: `role_code,kpi_key`. Indexes: `fk_rk_kpi` (kpi_key).

### role_permissions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| role_code | varchar(32) | no |  | PRI |
| permission_code | varchar(48) | no |  | PRI |

Foreign keys: `permission_code` → `permissions.code`; `role_code` → `roles.code`.

Primary key: `role_code,permission_code`. Indexes: `fk_rp_permission` (permission_code).

### salary_components

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| structure_id | char(36) | no |  | MUL |
| line_no | int(11) | no |  |  |
| code | varchar(32) | no |  |  |
| name | varchar(120) | no |  |  |
| type_code | varchar(24) | no |  | MUL |
| expense_account_id | char(36) | yes | NULL | MUL |
| liability_account_id | char(36) | yes | NULL | MUL |
| is_active | tinyint(1) | no | 1 |  |

Foreign keys: `expense_account_id` → `accounts.id`; `liability_account_id` → `accounts.id`; `structure_id` → `salary_structures.id`; `type_code` → `payroll_component_types.code`.

Primary key: `id`. Indexes: `fk_component_expense` (expense_account_id); `fk_component_liability` (liability_account_id); `fk_component_type` (type_code); unique `uq_salary_component` (structure_id,code).

### salary_structures

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(120) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_structure_tenant` (tenant_id); unique `uq_salary_structure` (entity_id,code).

### scheduled_cash_items

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| description | varchar(255) | no |  |  |
| flow | varchar(3) | no |  |  |
| amount | decimal(19,4) | no |  |  |
| due_date | date | no |  |  |
| frequency_code | varchar(16) | yes | NULL | MUL |
| repeat_until | date | yes | NULL |  |
| is_active | tinyint(1) | no | 1 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `frequency_code` → `payment_frequencies.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_cash_item_tenant` (tenant_id); `fk_item_frequency` (frequency_code); `idx_item_entity` (entity_id,is_active,due_date).

Checks: `chk_item_amount`: `amount` > 0; `chk_item_flow`: `flow` in ('IN','OUT').

### scheduled_jobs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| interval_minutes | int(11) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| last_run_at | datetime(3) | yes | NULL |  |

Primary key: `code`.

### schema_migrations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| name | varchar(190) | no |  | PRI |
| applied_at | varchar(32) | no |  |  |

Primary key: `name`.

### score_components

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| model_code | varchar(32) | no |  | PRI |
| component_key | varchar(40) | no |  | PRI |
| label | varchar(96) | no |  |  |
| formula | varchar(255) | no |  |  |
| coefficient | decimal(12,6) | yes | NULL |  |
| unit_code | varchar(8) | no | 'TIMES' | MUL |
| sort_order | int(11) | no |  |  |

Foreign keys: `model_code` → `score_models.code`; `unit_code` → `ratio_units.code`.

Primary key: `model_code,component_key`. Indexes: `fk_score_component_unit` (unit_code).

### score_models

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| family | varchar(16) | no |  |  |
| label | varchar(96) | no |  |  |
| method | varchar(16) | no |  |  |
| intercept | decimal(12,6) | no | 0.000000 |  |
| higher_is_better | tinyint(1) | yes | NULL |  |
| years_required | tinyint(4) | no |  |  |
| applicability | varchar(1000) | no |  |  |
| source | varchar(600) | no |  |  |
| sort_order | int(11) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |

Primary key: `code`.

Checks: `chk_score_family`: `family` in ('ALTMAN','PIOTROSKI','BENEISH','QUALITY','GROWTH'); `chk_score_method`: `method` in ('LINEAR','SIGNALS','INDICATORS','GROWTH'); `chk_score_years`: `years_required` between 1 and 10.

### score_profiles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| description | varchar(400) | no |  |  |
| model_code | varchar(32) | no |  | MUL |
| is_default | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `model_code` → `score_models.code`.

Primary key: `code`. Indexes: `fk_score_profile_model` (model_code).

### score_zones

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| model_code | varchar(32) | no |  | PRI |
| zone_code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| lower_bound | decimal(12,6) | yes | NULL |  |
| lower_inclusive | tinyint(1) | no | 1 |  |
| tone | varchar(16) | no |  |  |
| description | varchar(400) | no |  |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `model_code` → `score_models.code`.

Primary key: `model_code,zone_code`.

Checks: `chk_score_zone_tone`: `tone` in ('positive','warning','negative').

### source_conflict_decisions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| period_id | char(36) | no |  | MUL |
| authoritative_source | varchar(160) | no |  |  |
| superseded_sources_json | text | no |  |  |
| reversed_journals_json | text | no |  |  |
| reason | varchar(500) | no |  |  |
| decided_by | char(36) | no |  |  |
| decided_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `period_id` → `accounting_periods.id`.

Primary key: `id`. Indexes: `fk_scd_period` (period_id); `idx_scd_entity` (entity_id,period_id); `idx_scd_tenant` (tenant_id,decided_at).

### statement_checks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(8) | no |  | PRI |
| name | varchar(80) | no |  |  |
| description | varchar(400) | no |  |  |
| severity | varchar(12) | no |  |  |
| is_implemented | tinyint(1) | no |  |  |
| resolution | varchar(400) | yes | NULL |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### statement_frequencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| months | int(11) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### statement_imports

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| title | varchar(160) | no |  |  |
| frequency_code | varchar(16) | no | 'ANNUAL' | MUL |
| expenses_negative | tinyint(1) | no | 0 |  |
| retained_account_id | char(36) | yes | NULL | MUL |
| status | varchar(12) | no | 'DRAFT' |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `frequency_code` → `statement_frequencies.code`; `retained_account_id` → `accounts.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_stmt_import_frequency` (frequency_code); `fk_stmt_import_retained` (retained_account_id); `fk_stmt_import_tenant` (tenant_id); `idx_statement_import` (entity_id,created_at).

Checks: `chk_statement_import_status`: `status` in ('DRAFT','SUBMITTED','POSTED','REJECTED').

### statement_import_columns

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| import_id | char(36) | no |  | PRI |
| kind_code | varchar(16) | no |  | PRI |
| column_no | int(11) | no |  | PRI |
| heading | varchar(64) | no |  |  |
| period_end | date | yes | NULL |  |

Foreign keys: `import_id` → `statement_imports.id`; `kind_code` → `statement_kinds.code`.

Primary key: `import_id,kind_code,column_no`. Indexes: `fk_stmt_column_kind` (kind_code).

### statement_import_journals

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| import_id | char(36) | no |  | PRI |
| journal_id | char(36) | no |  | PRI |
| period_end | date | no |  |  |

Foreign keys: `import_id` → `statement_imports.id`; `journal_id` → `journals.id`.

Primary key: `import_id,journal_id`. Indexes: `fk_stmt_journal` (journal_id).

### statement_import_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| import_id | char(36) | no |  | PRI |
| kind_code | varchar(16) | no |  | PRI |
| line_no | int(11) | no |  | PRI |
| line_key | varchar(160) | no |  |  |
| label | varchar(255) | no |  |  |
| amounts | text | no |  |  |

Foreign keys: `import_id` → `statement_imports.id`.

Primary key: `import_id,kind_code,line_no`.

### statement_kinds

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(64) | no |  |  |
| statement | char(2) | yes | NULL |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### statement_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| statement | varchar(8) | no |  | PRI |
| line_key | varchar(32) | no |  | PRI |
| kind | varchar(8) | no |  | PRI |
| label | varchar(96) | no |  |  |
| emphasis | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `statement,line_key,kind`.

Checks: `chk_line_kind`: `kind` in ('SECTION','TOTAL','LABEL').

### statement_line_maps

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| entity_id | char(36) | no |  | PRI |
| kind_code | varchar(16) | no |  | PRI |
| line_key | varchar(160) | no |  | PRI |
| treatment | varchar(16) | no |  |  |
| account_id | char(36) | yes | NULL | MUL |
| method_code | varchar(24) | no | 'MANUAL' | MUL |
| review_status | varchar(16) | no | 'APPROVED' |  |
| reviewed_by | char(36) | yes | NULL |  |
| reviewed_at | datetime(3) | yes | NULL |  |
| updated_by | char(36) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `account_id` → `accounts.id`; `entity_id` → `legal_entities.id`; `method_code` → `mapping_methods.code`.

Primary key: `entity_id,kind_code,line_key`. Indexes: `fk_stmt_map_account` (account_id); `fk_stmt_map_method` (method_code).

Checks: `chk_stmt_account`: `treatment` = 'ACCOUNT' = (`account_id` is not null); `chk_stmt_review`: `review_status` in ('APPROVED','PENDING_REVIEW'); `chk_stmt_treatment`: `treatment` in ('ACCOUNT','IGNORE','NET_CASH_CHANGE').

### statement_line_map_history

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | bigint(20) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| kind_code | varchar(16) | no |  |  |
| line_key | varchar(160) | no |  |  |
| action | varchar(16) | no |  |  |
| treatment | varchar(16) | yes | NULL |  |
| account_id | char(36) | yes | NULL |  |
| method_code | varchar(24) | yes | NULL |  |
| review_status | varchar(16) | yes | NULL |  |
| import_id | char(36) | yes | NULL |  |
| changed_by | char(36) | no |  |  |
| changed_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`.

Primary key: `id`. Indexes: `idx_map_history_line` (entity_id,kind_code,line_key,changed_at); `idx_map_history_tenant` (tenant_id,changed_at).

Checks: `chk_map_history_action`: `action` in ('SUGGESTED','CONFIRMED','CHANGED','CLEARED').

### statement_line_meanings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| kind_code | varchar(16) | no |  | PRI |
| pattern | varchar(96) | no |  | PRI |
| meaning | varchar(32) | no |  | MUL |
| sign_rule | varchar(12) | no | 'AS_STATED' |  |

Foreign keys: `kind_code` → `statement_kinds.code`; `meaning` → `statement_meanings.code`.

Primary key: `kind_code,pattern`. Indexes: `fk_line_meaning_meaning` (meaning).

### statement_line_rules

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | int(11) | no |  | PRI |
| phrase | varchar(80) | no |  | UNI |
| subtype_code | varchar(32) | no |  | MUL |
| control_role | varchar(48) | yes | NULL | MUL |
| priority | int(11) | no |  |  |

Foreign keys: `control_role` → `control_account_roles.code`; `subtype_code` → `account_subtypes.code`.

Primary key: `id`. Indexes: `fk_line_rule_role` (control_role); `fk_line_rule_subtype` (subtype_code); unique `uq_line_rule` (phrase).

### statement_meanings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(96) | no |  |  |
| is_total | tinyint(1) | no |  |  |

Primary key: `code`.

### statement_total_patterns

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| pattern | varchar(64) | no |  | PRI |

Primary key: `pattern`.

### status_labels

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| domain | varchar(24) | no |  | PRI |
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| description | varchar(255) | no |  |  |

Primary key: `domain,code`.

### stock_documents

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| type_code | varchar(16) | no |  | MUL |
| number | varchar(32) | yes | NULL |  |
| document_date | date | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| narration | varchar(500) | no |  |  |
| offset_account_id | char(36) | yes | NULL | MUL |
| status | varchar(16) | no | 'DRAFT' |  |
| journal_id | char(36) | yes | NULL | MUL |
| source_document_id | char(36) | yes | NULL | MUL |
| total_value | decimal(19,4) | no | 0.0000 |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `journal_id` → `journals.id`; `offset_account_id` → `accounts.id`; `source_document_id` → `documents.id`; `type_code` → `stock_document_types.code`.

Primary key: `id`. Indexes: `fk_stockdoc_journal` (journal_id); `fk_stockdoc_offset` (offset_account_id); `fk_stockdoc_source` (source_document_id); `fk_stockdoc_type` (type_code); `idx_stockdoc` (tenant_id,entity_id,status,document_date); unique `uq_stock_number` (entity_id,type_code,number).

Checks: `chk_stock_status`: `status` in ('DRAFT','SUBMITTED','POSTED','REJECTED').

### stock_document_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| flow | varchar(8) | no |  |  |
| needs_offset | tinyint(1) | no | 0 |  |
| number_prefix | varchar(8) | no |  |  |
| is_system | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_stock_flow`: `flow` in ('IN','OUT','MOVE','VALUE').

### stock_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| stock_document_id | char(36) | no |  | MUL |
| line_no | int(11) | no |  |  |
| item_id | char(36) | no |  | MUL |
| warehouse_id | char(36) | no |  | MUL |
| to_warehouse_id | char(36) | yes | NULL | MUL |
| quantity | decimal(19,4) | no | 0.0000 |  |
| unit_cost | decimal(19,4) | yes | NULL |  |
| value | decimal(19,4) | no | 0.0000 |  |
| consumption | text | yes | NULL |  |

Foreign keys: `item_id` → `items.id`; `stock_document_id` → `stock_documents.id`; `to_warehouse_id` → `warehouses.id`; `warehouse_id` → `warehouses.id`.

Primary key: `id`. Indexes: `fk_stockline_to` (to_warehouse_id); `fk_stockline_wh` (warehouse_id); `idx_stockline_item` (item_id,warehouse_id); unique `uq_stock_line` (stock_document_id,line_no).

### subledgers

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | char(2) | no |  | PRI |
| label | varchar(48) | no |  |  |
| party_label | varchar(32) | no |  |  |
| party_plural | varchar(32) | no |  |  |
| document_plural | varchar(32) | no |  |  |
| settlement_label | varchar(32) | no |  |  |
| settlement_plural | varchar(32) | no |  |  |
| number_prefix | varchar(8) | no |  |  |
| control_role | varchar(32) | no |  | MUL |
| control_side | varchar(6) | no |  |  |
| on_account_type | varchar(32) | no |  |  |
| sort_order | int(11) | no |  |  |
| tax_role | varchar(32) | yes | NULL |  |

Foreign keys: `control_role` → `control_account_roles.code`.

Primary key: `code`. Indexes: `fk_subledger_role` (control_role).

Checks: `chk_subledger_side`: `control_side` in ('DEBIT','CREDIT').

### subscription_credit_notes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| number | varchar(32) | no |  | UNI |
| tenant_id | char(36) | no |  | MUL |
| invoice_id | char(36) | no |  | MUL |
| reason_code | varchar(32) | no |  | MUL |
| note | varchar(255) | yes | NULL |  |
| subtotal | decimal(19,4) | no |  |  |
| tax_amount | decimal(19,4) | no |  |  |
| amount | decimal(19,4) | no |  |  |
| currency | char(3) | no |  |  |
| issued_by | char(36) | yes | NULL |  |
| issued_by_name | varchar(160) | no |  |  |
| issued_at | datetime(3) | no |  |  |

Foreign keys: `invoice_id` → `subscription_invoices.id`; `reason_code` → `credit_note_reasons.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_credit_note_reason` (reason_code); `idx_credit_note_invoice` (invoice_id); `idx_credit_note_tenant` (tenant_id,issued_at); unique `number` (number).

Checks: `chk_credit_note_amounts`: `subtotal` >= 0 and `tax_amount` >= 0 and `amount` > 0 and `amount` = `subtotal` + `tax_amount`.

### subscription_events

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| event_code | varchar(48) | no |  | MUL |
| from_status | varchar(16) | yes | NULL |  |
| to_status | varchar(16) | yes | NULL |  |
| from_plan | varchar(32) | yes | NULL |  |
| to_plan | varchar(32) | yes | NULL |  |
| source | varchar(12) | no |  |  |
| actor_name | varchar(160) | no |  |  |
| detail | text | yes | NULL |  |
| occurred_at | datetime(3) | no |  |  |

Foreign keys: `event_code` → `subscription_event_types.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_subscription_event_type` (event_code); `idx_subscription_event_tenant` (tenant_id,occurred_at).

Checks: `chk_subscription_event_source`: `source` in ('OPERATOR','GATEWAY','CUSTOMER','SYSTEM').

### subscription_event_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(48) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |

Primary key: `code`.

### subscription_invoices

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| number | varchar(32) | no |  | UNI |
| plan_code | varchar(32) | no |  |  |
| period_start | date | no |  |  |
| period_end | date | no |  |  |
| amount | decimal(19,4) | no |  |  |
| subtotal | decimal(19,4) | no |  |  |
| tax_label | varchar(64) | yes | NULL |  |
| tax_rate | decimal(7,4) | no | 0.0000 |  |
| tax_amount | decimal(19,4) | no | 0.0000 |  |
| currency | char(3) | no |  |  |
| status | varchar(20) | no | 'ISSUED' |  |
| issued_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `idx_invoice_tenant` (tenant_id,issued_at); unique `number` (number).

Checks: `chk_invoice_status`: `status` in ('ISSUED','PAID','VOID','CREDITED').

### subscription_payments

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| invoice_id | char(36) | yes | NULL | MUL |
| method | varchar(8) | no |  |  |
| gateway_code | varchar(32) | yes | NULL |  |
| mode | varchar(8) | yes | NULL |  |
| provider_ref | varchar(96) | yes | NULL |  |
| amount | decimal(19,4) | no |  |  |
| currency | char(3) | no |  |  |
| status | varchar(16) | no |  |  |
| reference | varchar(96) | yes | NULL |  |
| recorded_by | char(36) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `invoice_id` → `subscription_invoices.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_payment_invoice` (invoice_id); `idx_payment_tenant` (tenant_id,created_at).

Checks: `chk_payment_method`: `method` in ('GATEWAY','MANUAL'); `chk_payment_status`: `status` in ('SUCCEEDED','FAILED').

### subscription_refunds

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| payment_id | char(36) | no |  | MUL |
| credit_note_id | char(36) | no |  | MUL |
| amount | decimal(19,4) | no |  |  |
| currency | char(3) | no |  |  |
| method | varchar(8) | no |  |  |
| reference | varchar(96) | no |  |  |
| recorded_by | char(36) | yes | NULL |  |
| recorded_by_name | varchar(160) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `credit_note_id` → `subscription_credit_notes.id`; `payment_id` → `subscription_payments.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `idx_refund_credit_note` (credit_note_id); `idx_refund_payment` (payment_id); `idx_refund_tenant` (tenant_id,created_at).

Checks: `chk_refund_amount`: `amount` > 0; `chk_refund_method`: `method` = 'MANUAL'.

### subscription_transitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| from_status | varchar(16) | no |  | PRI |
| to_status | varchar(16) | no |  | PRI |
| allowed_sources | varchar(64) | no |  |  |
| description | varchar(255) | no |  |  |

Primary key: `from_status,to_status`.

Checks: `chk_transition_from`: `from_status` in ('TRIAL','ACTIVE','PAST_DUE','CANCELLED'); `chk_transition_to`: `to_status` in ('TRIAL','ACTIVE','PAST_DUE','CANCELLED').

### support_categories

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### support_messages

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| ticket_id | char(36) | no |  | MUL |
| author_kind | varchar(8) | no |  |  |
| author_name | varchar(160) | no |  |  |
| body | varchar(4000) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `ticket_id` → `support_tickets.id`.

Primary key: `id`. Indexes: `idx_support_message` (ticket_id,created_at).

Checks: `chk_support_author`: `author_kind` in ('USER','OPERATOR').

### support_tickets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| subject | varchar(160) | no |  |  |
| category_code | varchar(24) | no |  | MUL |
| status | varchar(16) | no | 'OPEN' |  |
| opened_by | char(36) | no |  | MUL |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `category_code` → `support_categories.code`; `opened_by` → `users.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_support_category` (category_code); `fk_support_user` (opened_by); `idx_support_tenant` (tenant_id,updated_at).

Checks: `chk_support_status`: `status` in ('OPEN','ANSWERED','CLOSED').

### sync_frequencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| minutes | int(11) | yes | NULL |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

Checks: `chk_sync_minutes`: `minutes` is null or `minutes` >= 5.

### sync_runs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| connection_id | char(36) | no |  | MUL |
| dataset_code | varchar(24) | yes | NULL |  |
| trigger_code | varchar(12) | no |  |  |
| mode | varchar(12) | no |  |  |
| status | varchar(12) | no | 'RUNNING' | MUL |
| attempt | int(11) | no | 1 |  |
| retry_of | char(36) | yes | NULL |  |
| next_retry_at | datetime(3) | yes | NULL |  |
| started_at | datetime(3) | no |  |  |
| finished_at | datetime(3) | yes | NULL |  |
| records_read | int(11) | no | 0 |  |
| records_new | int(11) | no | 0 |  |
| records_skipped | int(11) | no | 0 |  |
| records_changed | int(11) | no | 0 |  |
| records_failed | int(11) | no | 0 |  |
| reconciliation_status | varchar(16) | yes | NULL |  |
| import_batch_id | char(36) | yes | NULL | MUL |
| cursor_before | varchar(64) | yes | NULL |  |
| cursor_after | varchar(64) | yes | NULL |  |
| error | varchar(1000) | yes | NULL |  |
| created_by | char(36) | yes | NULL |  |

Foreign keys: `connection_id` → `connections.id`; `import_batch_id` → `import_batches.id`.

Primary key: `id`. Indexes: `fk_run_batch` (import_batch_id); `idx_run_connection` (connection_id,started_at); `idx_run_retry` (status,next_retry_at); `idx_sync_runs_tenant_id` (tenant_id).

Checks: `chk_run_mode`: `mode` in ('FULL','INCREMENTAL','TEST','FEED'); `chk_run_status`: `status` in ('RUNNING','SUCCEEDED','FAILED','PARTIAL'); `chk_run_trigger`: `trigger_code` in ('MANUAL','SCHEDULE','RETRY','INITIAL','UPLOAD','TEST','FEED','WEBHOOK').

### sync_run_logs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| run_id | char(36) | no |  | PRI |
| seq | int(11) | no |  | PRI |
| level | varchar(8) | no |  |  |
| message | varchar(1000) | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `run_id` → `sync_runs.id`.

Primary key: `run_id,seq`.

Checks: `chk_log_level`: `level` in ('INFO','WARN','ERROR').

### sync_targets

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(64) | no |  |  |
| import_kind | varchar(24) | yes | NULL | MUL |
| columns_spec | varchar(255) | no |  |  |
| needs_entity | tinyint(1) | no | 0 |  |
| direction | varchar(8) | no | 'IN' |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `import_kind` → `import_kinds.code`.

Primary key: `code`. Indexes: `fk_target_import_kind` (import_kind).

Checks: `chk_target_direction`: `direction` in ('IN','OUT').

### tasks

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | yes | NULL | MUL |
| title | varchar(200) | no |  |  |
| description | text | yes | NULL |  |
| priority_code | varchar(16) | no | 'NORMAL' | MUL |
| status_code | varchar(16) | no | 'OPEN' | MUL |
| assignee_id | char(36) | yes | NULL | MUL |
| due_date | date | yes | NULL |  |
| link | varchar(255) | yes | NULL |  |
| created_by | char(36) | no |  | MUL |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |
| completed_at | datetime(3) | yes | NULL |  |

Foreign keys: `assignee_id` → `users.id`; `created_by` → `users.id`; `entity_id` → `legal_entities.id`; `priority_code` → `task_priorities.code`; `status_code` → `task_statuses.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_task_assignee` (assignee_id); `fk_task_creator` (created_by); `fk_task_entity` (entity_id); `fk_task_priority` (priority_code); `fk_task_status` (status_code); `idx_task_assignee` (tenant_id,assignee_id,status_code); `idx_task_creator` (tenant_id,created_by).

Checks: `chk_task_link`: `link` is null or `link` like '/%'.

### task_attachments

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| task_id | char(36) | no |  | MUL |
| label | varchar(160) | no |  |  |
| location | varchar(500) | no |  |  |
| added_by | char(36) | no |  | MUL |
| created_at | datetime(3) | no |  |  |

Foreign keys: `added_by` → `users.id`; `task_id` → `tasks.id`.

Primary key: `id`. Indexes: `fk_attachment_task` (task_id); `fk_attachment_user` (added_by).

### task_comments

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| task_id | char(36) | no |  | MUL |
| author_id | char(36) | no |  | MUL |
| body | text | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `author_id` → `users.id`; `task_id` → `tasks.id`.

Primary key: `id`. Indexes: `fk_comment_author` (author_id); `idx_comment_task` (task_id,created_at).

### task_priorities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### task_statuses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| is_closed | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### tax_codes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| jurisdiction_code | char(2) | no |  | MUL |
| tax_type | varchar(16) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(96) | no |  |  |
| authority | varchar(96) | no |  |  |
| pack_code | varchar(32) | yes | NULL |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `jurisdiction_code` → `jurisdictions.code`; `tax_type` → `tax_types.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_taxcode_jurisdiction` (jurisdiction_code); `fk_taxcode_type` (tax_type); unique `uq_tax_code` (tenant_id,code).

### tax_filing_frequencies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(32) | no |  |  |
| months | int(11) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### tax_forms

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| code | varchar(32) | no |  | MUL |
| version | int(11) | no |  |  |
| jurisdiction_code | char(2) | no |  | MUL |
| tax_type | varchar(16) | no |  | MUL |
| name | varchar(128) | no |  |  |
| authority | varchar(96) | no |  |  |
| source_note | varchar(255) | no |  |  |
| effective_from | date | no |  |  |
| effective_to | date | yes | NULL |  |
| status | varchar(12) | no | 'DRAFT' |  |
| created_by | varchar(160) | no |  |  |
| created_at | datetime(3) | no |  |  |
| published_by | varchar(160) | yes | NULL |  |
| published_at | datetime(3) | yes | NULL |  |

Foreign keys: `jurisdiction_code` → `jurisdictions.code`; `tax_type` → `tax_types.code`.

Primary key: `id`. Indexes: `fk_tax_form_type` (tax_type); `idx_tax_form_lookup` (jurisdiction_code,tax_type,status,effective_from); unique `uq_tax_form_version` (code,version).

Checks: `chk_tax_form_dates`: `effective_to` is null or `effective_to` >= `effective_from`; `chk_tax_form_status`: `status` in ('DRAFT','PUBLISHED','RETIRED').

### tax_form_boxes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| form_id | char(36) | no |  | PRI |
| box_code | varchar(16) | no |  | PRI |
| label | varchar(255) | no |  |  |
| kind | varchar(8) | no |  |  |
| measure | varchar(8) | yes | NULL |  |
| ledger | varchar(2) | yes | NULL |  |
| whole_units | tinyint(1) | no | 0 |  |
| sort_order | int(11) | no |  |  |

Foreign keys: `form_id` → `tax_forms.id`.

Primary key: `form_id,box_code`.

Checks: `chk_tax_form_box_kind`: `kind` = 'SUM' and `measure` in ('TAXABLE','TAX') and (`ledger` is null or `ledger` in ('AR','AP')) or `kind` = 'FORMULA' and `measure` is null and `ledger` is null.

### tax_form_box_terms

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| form_id | char(36) | no |  | PRI |
| box_code | varchar(16) | no |  | PRI |
| term_box_code | varchar(16) | no |  | PRI |
| sign | tinyint(4) | no |  |  |

Foreign keys: `box_code` → `tax_form_boxes.box_code`; `form_id` → `tax_form_boxes.form_id`; `form_id` → `tax_form_boxes.form_id`; `term_box_code` → `tax_form_boxes.box_code`.

Primary key: `form_id,box_code,term_box_code`. Indexes: `fk_tax_form_term_target` (form_id,term_box_code).

Checks: `chk_tax_form_term_sign`: `sign` in (1,-1).

### tax_form_mappings

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| form_code | varchar(32) | no |  | PRI |
| box_code | varchar(16) | no |  | PRI |
| tax_code_id | char(36) | no |  | PRI |
| updated_by | char(36) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `tax_code_id` → `tax_codes.id`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,form_code,box_code,tax_code_id`. Indexes: `idx_tax_form_mapping_code` (tax_code_id).

### tax_packs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| pack_code | varchar(32) | no |  | PRI |
| name | varchar(96) | no |  |  |
| jurisdiction_code | char(2) | no |  | MUL |
| tax_type | varchar(16) | no |  | MUL |
| authority | varchar(96) | no |  |  |
| filing_frequency | varchar(16) | no |  | MUL |
| due_days | int(11) | no |  |  |
| source_note | varchar(255) | no |  |  |

Foreign keys: `filing_frequency` → `tax_filing_frequencies.code`; `jurisdiction_code` → `jurisdictions.code`; `tax_type` → `tax_types.code`.

Primary key: `pack_code`. Indexes: `fk_pack_frequency` (filing_frequency); `fk_pack_jurisdiction` (jurisdiction_code); `fk_pack_type` (tax_type).

### tax_pack_rates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| pack_code | varchar(32) | no |  | PRI |
| code | varchar(32) | no |  | PRI |
| name | varchar(96) | no |  |  |
| rate | decimal(7,4) | no |  |  |
| effective_from | date | no |  |  |

Foreign keys: `pack_code` → `tax_packs.pack_code`.

Primary key: `pack_code,code`.

### tax_rates

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| tax_code_id | char(36) | no |  | MUL |
| rate | decimal(7,4) | no |  |  |
| effective_from | date | no |  |  |
| effective_to | date | yes | NULL |  |
| status | varchar(16) | no | 'DRAFT' |  |
| note | varchar(255) | yes | NULL |  |
| prepared_by | char(36) | no |  |  |
| approved_by | char(36) | yes | NULL |  |
| approved_at | datetime(3) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `tax_code_id` → `tax_codes.id`.

Primary key: `id`. Indexes: `idx_tax_rates_tenant_id` (tenant_id); unique `uq_tax_rate` (tax_code_id,effective_from).

Checks: `chk_tax_rate_checker`: `approved_by` is null or `approved_by` <> `prepared_by`; `chk_tax_rate_range`: `rate` >= 0 and `rate` <= 100; `chk_tax_rate_status`: `status` in ('DRAFT','APPROVED').

### tax_registrations

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| tax_type | varchar(16) | no |  | MUL |
| jurisdiction_code | char(2) | no |  | MUL |
| registration_number | varchar(64) | no |  |  |
| filing_frequency | varchar(16) | no |  | MUL |
| due_days | int(11) | no | 30 |  |
| effective_from | date | no |  |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `filing_frequency` → `tax_filing_frequencies.code`; `jurisdiction_code` → `jurisdictions.code`; `tax_type` → `tax_types.code`.

Primary key: `id`. Indexes: `fk_taxreg_frequency` (filing_frequency); `fk_taxreg_jurisdiction` (jurisdiction_code); `fk_taxreg_type` (tax_type); `idx_tax_registrations_tenant_id` (tenant_id); unique `uq_tax_registration` (entity_id,tax_type,jurisdiction_code).

### tax_returns

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| tax_type | varchar(16) | no |  | MUL |
| period_from | date | no |  |  |
| period_to | date | no |  |  |
| reference | varchar(64) | yes | NULL |  |
| output_tax | decimal(19,4) | no |  |  |
| input_tax | decimal(19,4) | no |  |  |
| net_payable | decimal(19,4) | no |  |  |
| detail | text | no |  |  |
| status | varchar(16) | no | 'SUBMITTED' |  |
| journal_id | char(36) | yes | NULL | MUL |
| prepared_by | char(36) | no |  |  |
| filed_at | datetime(3) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| form_id | char(36) | yes | NULL | MUL |

Foreign keys: `entity_id` → `legal_entities.id`; `form_id` → `tax_forms.id`; `journal_id` → `journals.id`; `tax_type` → `tax_types.code`.

Primary key: `id`. Indexes: `fk_taxreturn_journal` (journal_id); `fk_taxreturn_type` (tax_type); `fk_tax_return_form` (form_id); `idx_taxreturn` (entity_id,tax_type,period_from); `idx_tax_returns_tenant_id` (tenant_id).

Checks: `chk_tax_return_status`: `status` in ('SUBMITTED','FILED','REJECTED').

### tax_return_lines

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| document_line_id | char(36) | no |  | PRI |
| return_id | char(36) | no |  | MUL |

Foreign keys: `document_line_id` → `document_lines.id`; `return_id` → `tax_returns.id`.

Primary key: `document_line_id`. Indexes: `fk_trl_return` (return_id).

### tax_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(16) | no |  | PRI |
| label | varchar(48) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### tenants

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| name | varchar(160) | no |  |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`.

### tenant_add_ons

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| add_on_code | varchar(32) | no |  | MUL |
| quantity | int(11) | no |  |  |
| status | varchar(12) | no | 'ACTIVE' |  |
| starts_on | date | no |  |  |
| ends_on | date | yes | NULL |  |
| source | varchar(12) | no |  |  |
| note | varchar(255) | yes | NULL |  |
| created_by | varchar(160) | no |  |  |
| created_at | datetime(3) | no |  |  |
| ended_by | varchar(160) | yes | NULL |  |
| ended_at | datetime(3) | yes | NULL |  |

Foreign keys: `add_on_code` → `add_ons.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_tao_add_on` (add_on_code); `idx_tenant_add_on` (tenant_id,status).

Checks: `chk_tao_dates`: `ends_on` is null or `ends_on` >= `starts_on`; `chk_tao_quantity`: `quantity` > 0; `chk_tao_source`: `source` in ('ADMIN','PURCHASE'); `chk_tao_status`: `status` in ('ACTIVE','ENDED').

### tenant_ai_token_credits

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| purchased_tokens | bigint(20) | no | 0 |  |
| granted_tokens | bigint(20) | no | 0 |  |
| consumed_tokens | bigint(20) | no | 0 |  |
| balance_tokens | bigint(20) | no | 0 |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `tenant_id`.

### tenant_capability_overrides

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| capability_code | varchar(64) | no |  | PRI |
| is_enabled | tinyint(1) | no |  |  |
| reason | varchar(255) | yes | NULL |  |
| set_by | varchar(160) | no |  |  |
| set_at | datetime(3) | no |  |  |

Foreign keys: `capability_code` → `module_capabilities.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,capability_code`. Indexes: `fk_tco_capability` (capability_code).

### tenant_deletion_requests

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| requested_by | varchar(64) | no |  |  |
| reason | varchar(255) | no |  |  |
| legal_hold | tinyint(1) | no | 0 |  |
| status | enum('PENDING','APPROVED','REJECTED','SUSPENDED') | no | 'PENDING' |  |
| retention_notes | text | yes | NULL |  |
| approved_by | varchar(64) | yes | NULL |  |
| approved_at | datetime(3) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |

Primary key: `id`. Indexes: `idx_del_tenant` (tenant_id).

### tenant_export_jobs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| requested_by | varchar(64) | no |  |  |
| status | enum('PENDING','PROCESSING','COMPLETED','FAILED') | no | 'PENDING' |  |
| manifest_json | longtext | yes | NULL |  |
| file_path | varchar(255) | yes | NULL |  |
| archive_size_bytes | bigint(20) | no | 0 |  |
| checksum_sha256 | varchar(64) | yes | NULL |  |
| error_message | varchar(500) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| completed_at | datetime(3) | yes | NULL |  |

Primary key: `id`. Indexes: `idx_export_tenant` (tenant_id).

### tenant_jurisdictions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| jurisdiction_code | char(2) | no |  | PRI |

Foreign keys: `jurisdiction_code` → `jurisdictions.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,jurisdiction_code`. Indexes: `fk_tj_jurisdiction` (jurisdiction_code).

### tenant_module_overrides

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| module_code | varchar(48) | no |  | PRI |
| is_enabled | tinyint(1) | no |  |  |
| reason | varchar(255) | no |  |  |
| changed_by | char(36) | no |  |  |
| changed_at | datetime(3) | no |  |  |

Foreign keys: `module_code` → `modules.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,module_code`. Indexes: `fk_override_module` (module_code).

### tenant_roles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| name | varchar(64) | no |  |  |
| description | varchar(160) | no |  |  |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `code`. Indexes: unique `uq_tenant_role_name` (tenant_id,name).

Checks: `chk_tenant_role_code`: `code` like 'ORG\\_%'.

### tenant_role_permissions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| role_code | varchar(32) | no |  | PRI |
| permission_code | varchar(48) | no |  | PRI |

Foreign keys: `permission_code` → `permissions.code`; `role_code` → `tenant_roles.code`.

Primary key: `role_code,permission_code`. Indexes: `fk_trp_permission` (permission_code).

### tenant_standards

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| standard_code | varchar(16) | no |  | PRI |

Foreign keys: `standard_code` → `accounting_standards.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,standard_code`. Indexes: `fk_ts_standard` (standard_code).

### tenant_status

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| status | varchar(16) | no | 'ACTIVE' |  |
| reason | varchar(255) | yes | NULL |  |
| changed_by | char(36) | yes | NULL |  |
| changed_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `tenant_id`.

Checks: `chk_tenant_status`: `status` in ('ACTIVE','SUSPENDED').

### tenant_subscriptions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| plan_code | varchar(32) | no |  | MUL |
| status | varchar(16) | no | 'TRIAL' |  |
| trial_ends_on | date | yes | NULL |  |
| renews_on | date | yes | NULL |  |
| grace_ends_on | date | yes | NULL |  |
| gateway_code | varchar(32) | yes | NULL |  |
| provider_subscription_ref | varchar(96) | yes | NULL |  |
| provider_customer_ref | varchar(96) | yes | NULL |  |
| updated_at | datetime(3) | no |  |  |
| cancel_at | date | yes | NULL |  |
| cancel_requested_by | char(36) | yes | NULL |  |
| cancel_requested_at | datetime(3) | yes | NULL |  |

Foreign keys: `plan_code` → `plans.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id`. Indexes: `fk_subscription_plan` (plan_code).

Checks: `chk_subscription_status`: `status` in ('TRIAL','ACTIVE','PAST_DUE','CANCELLED').

### treasury_policies

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| entity_id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| minimum_cash | decimal(19,4) | no |  |  |
| note | varchar(255) | yes | NULL |  |
| updated_by | char(36) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `entity_id`. Indexes: `fk_treasury_policy_tenant` (tenant_id).

### usage_daily

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| tenant_id | char(36) | no |  | PRI |
| meter_code | varchar(32) | no |  | PRI |
| usage_day | date | no |  | PRI |
| quantity | bigint(20) | no | 0 |  |

Foreign keys: `meter_code` → `usage_meters.code`; `tenant_id` → `tenants.id`.

Primary key: `tenant_id,meter_code,usage_day`. Indexes: `idx_usage_meter_day` (meter_code,usage_day).

Checks: `chk_usage_daily_quantity`: `quantity` >= 0.

### usage_events

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| meter_code | varchar(32) | no |  | MUL |
| quantity | bigint(20) | no |  |  |
| user_id | char(36) | yes | NULL |  |
| subject_type | varchar(48) | yes | NULL |  |
| subject_id | varchar(64) | yes | NULL |  |
| occurred_at | datetime(3) | no |  |  |

Foreign keys: `meter_code` → `usage_meters.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_usage_event_meter` (meter_code); `idx_usage_event_tenant` (tenant_id,meter_code,occurred_at).

Checks: `chk_usage_event_quantity`: `quantity` > 0.

### usage_meters

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(32) | no |  | PRI |
| label | varchar(80) | no |  |  |
| unit | varchar(32) | no |  |  |
| description | varchar(255) | no |  |  |
| keeps_events | tinyint(1) | no |  |  |
| sort_order | int(11) | no |  |  |

Primary key: `code`.

### users

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| email | varchar(190) | no |  | UNI |
| name | varchar(160) | no |  |  |
| password_hash | varchar(255) | no |  |  |
| locale | varchar(16) | no | 'en' |  |
| time_zone | varchar(64) | no | 'UTC' |  |
| all_entities | tinyint(1) | no | 1 |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: unique `email` (email); `fk_users_tenant` (tenant_id).

### user_announcement_dismissals

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| announcement_id | char(36) | no |  | PRI |
| dismissed_at | datetime(3) | no |  |  |

Foreign keys: `announcement_id` → `platform_announcements.id`; `user_id` → `users.id`.

Primary key: `user_id,announcement_id`. Indexes: `fk_dismissal_announcement` (announcement_id).

### user_entities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| entity_id | char(36) | no |  | PRI |

Foreign keys: `entity_id` → `legal_entities.id`; `user_id` → `users.id`.

Primary key: `user_id,entity_id`. Indexes: `fk_ue_entity` (entity_id).

### user_entity_roles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | bigint(20) | no |  | PRI |
| user_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| platform_role_code | varchar(32) | yes | NULL | MUL |
| tenant_role_code | varchar(32) | yes | NULL | MUL |
| role_code | varchar(32) | yes | NULL |  |

Foreign keys: `entity_id` → `legal_entities.id`; `platform_role_code` → `roles.code`; `tenant_role_code` → `tenant_roles.code`; `user_id` → `users.id`.

Primary key: `id`. Indexes: `fk_uer_entity` (entity_id); `fk_uer_platform_role` (platform_role_code); `fk_uer_tenant_role` (tenant_role_code); unique `uq_user_entity_role` (user_id,entity_id,role_code).

Checks: `chk_user_entity_role_one`: `platform_role_code` is null <> (`tenant_role_code` is null).

### user_fpa_views

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| view_code | varchar(24) | no |  | MUL |
| measures | varchar(255) | yes | NULL |  |
| sections | varchar(255) | yes | NULL |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `user_id` → `users.id`; `view_code` → `fpa_views.code`.

Primary key: `user_id`. Indexes: `fk_ufv_view` (view_code).

### user_identities

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| provider_id | char(36) | no |  | PRI |
| subject | varchar(190) | no |  | PRI |
| user_id | char(36) | no |  | MUL |
| created_at | datetime(3) | no |  |  |

Foreign keys: `provider_id` → `oidc_providers.id`; `user_id` → `users.id`.

Primary key: `provider_id,subject`. Indexes: `fk_identity_user` (user_id).

### user_mfa

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| secret_enc | varchar(255) | no |  |  |
| confirmed_at | datetime(3) | yes | NULL |  |
| last_step | bigint(20) | no | 0 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `user_id` → `users.id`.

Primary key: `user_id`.

### user_navigation_items

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| kind | varchar(12) | no |  | PRI |
| module_code | varchar(48) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| touched_at | datetime(3) | no |  |  |

Foreign keys: `module_code` → `modules.code`; `user_id` → `users.id`.

Primary key: `user_id,kind,module_code`. Indexes: `fk_nav_item_module` (module_code); `idx_nav_items_recent` (user_id,kind,touched_at); `idx_nav_items_tenant` (tenant_id).

Checks: `chk_nav_item_kind`: `kind` in ('FAVOURITE','RECENT').

### user_notification_prefs

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| topic_code | varchar(32) | no |  | PRI |
| enabled | tinyint(1) | no |  |  |

Foreign keys: `topic_code` → `notification_topics.code`; `user_id` → `users.id`.

Primary key: `user_id,topic_code`. Indexes: `fk_pref_topic` (topic_code).

### user_recovery_codes

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| user_id | char(36) | no |  | MUL |
| code_hash | char(64) | no |  |  |
| used_at | datetime(3) | yes | NULL |  |

Foreign keys: `user_id` → `users.id`.

Primary key: `id`. Indexes: unique `uq_recovery` (user_id,code_hash).

### user_roles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| role_code | varchar(32) | no |  | PRI |

Foreign keys: `role_code` → `roles.code`; `user_id` → `users.id`.

Primary key: `user_id,role_code`. Indexes: `fk_user_roles_role` (role_code).

### user_security

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| sessions_valid_after | datetime(3) | no |  |  |

Foreign keys: `user_id` → `users.id`.

Primary key: `user_id`.

### user_sessions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| user_id | char(36) | no |  | MUL |
| tenant_id | char(36) | no |  | MUL |
| token_hash | char(64) | no |  | UNI |
| ip | varchar(64) | yes | NULL |  |
| user_agent | varchar(255) | yes | NULL |  |
| created_at | datetime(3) | no |  |  |
| last_seen_at | datetime(3) | no |  |  |
| expires_at | datetime(3) | no |  |  |
| revoked_at | datetime(3) | yes | NULL |  |

Foreign keys: `user_id` → `users.id`.

Primary key: `id`. Indexes: `idx_session_user` (user_id,revoked_at,expires_at); `idx_user_sessions_tenant_id` (tenant_id); unique `token_hash` (token_hash).

### user_tenant_roles

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| user_id | char(36) | no |  | PRI |
| role_code | varchar(32) | no |  | PRI |

Foreign keys: `role_code` → `tenant_roles.code`; `user_id` → `users.id`.

Primary key: `user_id,role_code`. Indexes: `fk_utr_role` (role_code).

### warehouses

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| code | varchar(32) | no |  |  |
| name | varchar(160) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| created_at | datetime(3) | no |  |  |

Foreign keys: `entity_id` → `legal_entities.id`.

Primary key: `id`. Indexes: `idx_warehouses_tenant_id` (tenant_id); unique `uq_warehouse` (entity_id,code).

### workflow_actions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| instance_id | char(36) | no |  | MUL |
| step_no | int(11) | no |  |  |
| action | varchar(8) | no |  |  |
| actor_id | char(36) | no |  |  |
| actor_name | varchar(160) | no |  |  |
| note | varchar(255) | yes | NULL |  |
| acted_at | datetime(3) | no |  |  |

Foreign keys: `instance_id` → `workflow_instances.id`.

Primary key: `id`. Indexes: `idx_workflow_action_instance` (instance_id).

Checks: `chk_workflow_action`: `action` in ('APPROVE','REJECT').

### workflow_definitions

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| subject_type | varchar(24) | no |  | MUL |
| name | varchar(160) | no |  |  |
| is_active | tinyint(1) | no | 1 |  |
| active_key | varchar(64) | yes | NULL | UNI |
| created_by | char(36) | no |  |  |
| created_at | datetime(3) | no |  |  |
| updated_at | datetime(3) | no |  |  |

Foreign keys: `subject_type` → `workflow_subject_types.code`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_workflow_subject` (subject_type); `idx_workflow_tenant` (tenant_id); unique `uq_workflow_active` (active_key).

### workflow_instances

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| id | char(36) | no |  | PRI |
| tenant_id | char(36) | no |  | MUL |
| entity_id | char(36) | no |  | MUL |
| subject_type | varchar(24) | no |  | MUL |
| subject_id | char(36) | no |  |  |
| definition_id | char(36) | no |  | MUL |
| amount | decimal(19,4) | no |  |  |
| status | varchar(12) | no | 'RUNNING' |  |
| current_step | int(11) | yes | NULL |  |
| step_started_at | datetime(3) | yes | NULL |  |
| started_by | char(36) | no |  |  |
| started_at | datetime(3) | no |  |  |
| finished_at | datetime(3) | yes | NULL |  |

Foreign keys: `definition_id` → `workflow_definitions.id`; `entity_id` → `legal_entities.id`; `tenant_id` → `tenants.id`.

Primary key: `id`. Indexes: `fk_workflow_instance_definition` (definition_id); `idx_workflow_instance_entity` (entity_id); `idx_workflow_instance_subject` (subject_type,subject_id); `idx_workflow_instance_tenant` (tenant_id,status).

Checks: `chk_workflow_instance_status`: `status` in ('RUNNING','APPROVED','REJECTED','CANCELLED').

### workflow_instance_steps

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| instance_id | char(36) | no |  | PRI |
| step_no | int(11) | no |  | PRI |
| name | varchar(96) | no |  |  |
| approver_code | varchar(32) | no |  |  |
| approver_name | varchar(96) | no |  |  |
| sla_hours | int(11) | yes | NULL |  |

Foreign keys: `instance_id` → `workflow_instances.id`.

Primary key: `instance_id,step_no`.

### workflow_steps

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| definition_id | char(36) | no |  | PRI |
| step_no | int(11) | no |  | PRI |
| name | varchar(96) | no |  |  |
| role_code | varchar(32) | yes | NULL | MUL |
| tenant_role_code | varchar(32) | yes | NULL | MUL |
| approver_code | varchar(32) | yes | NULL |  |
| min_amount | decimal(19,4) | no | 0.0000 |  |
| sla_hours | int(11) | yes | NULL |  |

Foreign keys: `definition_id` → `workflow_definitions.id`; `role_code` → `roles.code`; `tenant_role_code` → `tenant_roles.code`.

Primary key: `definition_id,step_no`. Indexes: `fk_workflow_step_role` (role_code); `fk_workflow_step_tenant_role` (tenant_role_code).

Checks: `chk_workflow_step_amount`: `min_amount` >= 0; `chk_workflow_step_role`: `role_code` is null <> (`tenant_role_code` is null); `chk_workflow_step_sla`: `sla_hours` is null or `sla_hours` > 0.

### workflow_subject_types

| Column | Type | Null | Default | Key |
|---|---|---|---|---|
| code | varchar(24) | no |  | PRI |
| label | varchar(96) | no |  |  |
| description | varchar(255) | no |  |  |

Primary key: `code`.
