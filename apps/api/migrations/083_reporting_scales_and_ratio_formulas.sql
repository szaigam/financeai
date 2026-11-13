-- Reporting scales as reference data. A company's figures can be shown in units, thousands, lakhs, millions, crores or
-- billions. The divisor and suffix live here, so the screens hold no list of their own and a new scale needs no
-- release.
CREATE TABLE IF NOT EXISTS reporting_scales (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(32) NOT NULL,
  divisor DECIMAL(20,0) NOT NULL,
  suffix VARCHAR(8) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO reporting_scales (code, label, divisor, suffix, sort_order) VALUES
  ('UNITS', 'Units', 1, '', 1),
  ('THOUSANDS', 'Thousands', 1000, 'K', 2),
  ('LAKHS', 'Lakhs', 100000, 'L', 3),
  ('MILLIONS', 'Millions', 1000000, 'M', 4),
  ('CRORES', 'Crores', 10000000, 'Cr', 5),
  ('BILLIONS', 'Billions', 1000000000, 'B', 6)
ON DUPLICATE KEY UPDATE label = VALUES(label), divisor = VALUES(divisor), suffix = VALUES(suffix), sort_order = VALUES(sort_order);
-- @@
-- Each ratio names its formula in the registry, so a ratio on screen opens the registry's definition, version,
-- dependencies and calculation history. The two registries name a few metrics differently; those links are stated
-- here rather than guessed by name in the screens. A ratio with no registry formula keeps NULL and shows the engine's
-- own formula and inputs.
ALTER TABLE ratio_definitions ADD COLUMN IF NOT EXISTS formula_id VARCHAR(32) NULL AFTER ratio_key;
-- @@
UPDATE ratio_definitions r
JOIN financial_formula_definitions f ON f.metric_key = r.ratio_key
SET r.formula_id = f.formula_id
WHERE r.formula_id IS NULL;
-- @@
UPDATE ratio_definitions r
JOIN financial_formula_definitions f ON f.metric_key = CASE r.ratio_key WHEN 'return_on_assets' THEN 'roa' WHEN 'return_on_equity' THEN 'roe' END
SET r.formula_id = f.formula_id
WHERE r.formula_id IS NULL AND r.ratio_key IN ('return_on_assets', 'return_on_equity');
