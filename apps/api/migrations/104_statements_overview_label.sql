-- 104_statements_overview_label.sql
-- The Financial Statements group's first page had the group's own name, so the menu read "Financial Statements ›
-- Financial Statements". It follows the other groups' first pages (FP&A Overview, Corporate Finance Overview).
UPDATE modules SET label = 'Statements Overview' WHERE code = 'statements' AND label = 'Financial Statements';
