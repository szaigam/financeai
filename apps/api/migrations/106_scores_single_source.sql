-- 106_scores_single_source.sql
-- Distress and quality scores (Altman Z, Piotroski F, Beneish M) are worked out by the scores engine, which the Financial
-- Health page shows in full: on an annual basis, under the company's chosen score convention, with each component. The
-- formula registry also worked them out inline for KPI cards, on the selected month's figures, so the same score showed
-- two values on one page (Altman Z'' 6.71 against 7.74; Beneish -2.44 against "not defined"). The cards are withdrawn;
-- every score a person sees now comes from the one engine. The Financial Health page owns them.
DELETE FROM module_metrics WHERE metric_key IN ('altman_z', 'piotroski_f', 'beneish_m');
-- @@
UPDATE metric_owners SET note = 'Shown by the scores engine on the Financial Health page, not as KPI cards' WHERE metric_key IN ('altman_z', 'piotroski_f', 'beneish_m');
