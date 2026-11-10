-- Comparable companies and precedent transactions now read each peer's revenue, EBITDA, EBIT and net income, give
-- quartiles for every multiple, and value the target on each basis it has figures for. No such model had been saved.
UPDATE model_kinds SET engine_code = 'PEERS', fields_json = '[
 {"key":"target_revenue","label":"Target revenue (LTM)","type":"amount","optional":true},
 {"key":"target_ebitda","label":"Target EBITDA (LTM)","type":"amount","optional":true},
 {"key":"target_ebit","label":"Target EBIT (LTM)","type":"amount","optional":true},
 {"key":"target_net_income","label":"Target net income (LTM)","type":"amount","optional":true},
 {"key":"net_debt","label":"Target net debt","type":"amount","optional":true},
 {"key":"shares_outstanding","label":"Target shares outstanding","type":"number","optional":true},
 {"key":"target_enterprise_value","label":"Target current enterprise value, to compare with peers","type":"amount","optional":true},
 {"key":"peers","label":"Peers. Figures you enter; no market data feed is connected.","type":"rows","columns":[
   {"key":"name","label":"Company"},{"key":"ticker","label":"Ticker"},{"key":"sector","label":"Sector"},{"key":"region","label":"Region"},
   {"key":"equity_value","label":"Market cap"},{"key":"enterprise_value","label":"Enterprise value"},{"key":"revenue","label":"Revenue"},
   {"key":"ebitda","label":"EBITDA"},{"key":"ebit","label":"EBIT"},{"key":"net_income","label":"Net income"}]}
]' WHERE code = 'comps';
-- @@
UPDATE model_kinds SET engine_code = 'PEERS', fields_json = '[
 {"key":"target_revenue","label":"Target revenue (LTM)","type":"amount","optional":true},
 {"key":"target_ebitda","label":"Target EBITDA (LTM)","type":"amount","optional":true},
 {"key":"target_ebit","label":"Target EBIT (LTM)","type":"amount","optional":true},
 {"key":"target_net_income","label":"Target net income (LTM)","type":"amount","optional":true},
 {"key":"net_debt","label":"Target net debt","type":"amount","optional":true},
 {"key":"shares_outstanding","label":"Target shares outstanding","type":"number","optional":true},
 {"key":"peers","label":"Transactions. Figures you enter; no market data feed is connected.","type":"rows","columns":[
   {"key":"name","label":"Target"},{"key":"acquirer","label":"Acquirer"},{"key":"date","label":"Announced (YYYY-MM-DD)"},{"key":"deal_type","label":"Deal type"},
   {"key":"sector","label":"Sector"},{"key":"region","label":"Region"},{"key":"enterprise_value","label":"Deal EV"},{"key":"equity_value","label":"Equity value"},
   {"key":"revenue","label":"Revenue"},{"key":"ebitda","label":"EBITDA"},{"key":"ebit","label":"EBIT"},{"key":"net_income","label":"Net income"}]}
]' WHERE code = 'precedents';
