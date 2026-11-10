-- Due diligence has its own page now, rather than a filtered deal list.
UPDATE modules SET route = '/investment-banking/due-diligence' WHERE code = 'due-diligence';
