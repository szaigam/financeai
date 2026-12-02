// Content for the public website. Descriptions are of what FinAI Suite does today; whether each feature is on offer, and
// in which plans, is read from the module catalogue at run time (GET /api/public/features), never written here. No
// customer counts, testimonials, certifications, results or company details appear in this file.

export interface Feature {
  slug: string; title: string; summary: string; who: string[]; problem: string; inputs: string[]; outputs: string[];
  /** Module codes (modules table) that deliver it; availability and plans come from these. */
  modules: string[]; related: string[]; dependsOn?: string;
}

export const FEATURES: Feature[] = [
  {
    slug: 'financial-statements', title: 'Financial statements and analysis',
    summary: 'Balance sheet, income statement, cash flow (indirect and direct) and changes in equity, drawn from posted journals for any period, year to date or comparative.',
    who: ['Finance managers', 'Chartered Accountants', 'CFOs'], problem: 'Statements assembled by hand in spreadsheets drift from the ledger and take days to tie out.',
    inputs: ['Posted journals, or uploaded trial balances and statements mapped to the chart of accounts'],
    outputs: ['Statements with comparatives', 'Drill-down to the ledger', 'Excel, PDF and PowerPoint exports'],
    modules: ['statements', 'fs-balance-sheet', 'fs-income-statement', 'fs-cash-flow', 'fs-equity'], related: ['ratio-analysis', 'financial-reports', 'data-imports'],
  },
  {
    slug: 'ratio-analysis', title: 'Ratio analysis',
    summary: 'Liquidity, solvency, profitability and efficiency ratios with DuPont analysis, each with its formula, inputs and source accounts shown.',
    who: ['Financial analysts', 'Credit and audit teams', 'CFOs'], problem: 'Ratios computed inconsistently, on unclear definitions, cannot be compared across periods or companies.',
    inputs: ['Ledger balances for the period and comparative period', 'Company assumptions where a ratio needs them (for example share price)'],
    outputs: ['Ratio register with trends', 'Formula transparency for every figure', 'Peer comparison with figures you enter'],
    modules: ['ratios', 'an-profitability', 'an-liquidity', 'an-solvency', 'an-efficiency'], related: ['common-size-trend', 'peer-benchmarking'],
    dependsOn: 'Market-based ratios need a share price and share count you enter; they stay blank until then.',
  },
  {
    slug: 'common-size-trend', title: 'Common-size and trend analysis',
    summary: 'Vertical (common-size) and horizontal analysis of the statements across periods.',
    who: ['Financial analysts', 'FP&A teams'], problem: 'Movements hidden in absolute figures are hard to see across many periods.',
    inputs: ['Posted balances for each period compared'], outputs: ['Percent-of-total statements', 'Period-on-period changes'],
    modules: ['an-horizontal', 'an-vertical'], related: ['ratio-analysis', 'variance-analysis'],
  },
  {
    slug: 'variance-analysis', title: 'Variance and movement analysis',
    summary: 'Budget against actual by account and period, and the movement of every balance between two dates.',
    who: ['FP&A teams', 'Finance managers'], problem: 'Explaining why results differ from plan takes manual reconciliation of several sources.',
    inputs: ['An approved budget or forecast version', 'Posted actuals'], outputs: ['Variances with favourable or adverse direction', 'Balance movement schedules'],
    modules: ['an-movement', 'fpa-variance'], related: ['forecasting-budgeting', 'financial-reports'],
  },
  {
    slug: 'financial-modelling', title: 'Financial modelling',
    summary: 'Driver-based three-statement models and scenarios built from the company\'s own actuals.',
    who: ['FP&A teams', 'Financial analysts'], problem: 'Models disconnected from actuals go stale and hide their assumptions.',
    inputs: ['Actuals from the ledger', 'Drivers and assumptions you set'], outputs: ['Projected statements', 'Scenario and sensitivity tables'],
    modules: ['modelling', 'scenarios'], related: ['forecasting-budgeting', 'valuation-dcf'],
  },
  {
    slug: 'forecasting-budgeting', title: 'Forecasting and budgeting',
    summary: 'Budgets and rolling forecasts with versions, approval, statistical forecast runs and accuracy against actuals.',
    who: ['FP&A teams', 'CFOs'], problem: 'Plans kept in many files have no version control, approval or accuracy tracking.',
    inputs: ['Posted actuals', 'Drivers, assumptions and manual entries'], outputs: ['Versioned budgets and forecasts', 'Variance and forecast accuracy'],
    modules: ['budgeting', 'forecasting', 'fpa-rolling', 'planning'], related: ['variance-analysis', 'cash-flow-runway'],
  },
  {
    slug: 'cash-flow-runway', title: 'Cash flow and runway',
    summary: 'A 13-week direct cash forecast from open invoices, bills, loan schedules and scheduled items, with a monthly view, saved versions, approval, and actual against forecast.',
    who: ['CFOs', 'Treasurers', 'Business owners'], problem: 'Cash shortfalls are found too late when the forecast is not tied to open items and loans.',
    inputs: ['Open receivables and payables', 'Loan schedules', 'Scheduled receipts and payments', 'Cash balances'],
    outputs: ['Weekly and monthly forecast', 'Runway', 'Variance explanations and forecast accuracy'],
    modules: ['cash-flow-mgmt', 'tr-forecast'], related: ['treasury-liquidity', 'debt-covenants'],
  },
  {
    slug: 'treasury-liquidity', title: 'Treasury and liquidity',
    summary: 'Cash position by bank account, investment holdings, FX exposure and liquidity stress scenarios.',
    who: ['Treasurers', 'CFOs'], problem: 'Liquidity is unclear when cash, facilities and exposures sit in separate systems.',
    inputs: ['Bank accounts and statements', 'Holdings and facilities', 'Exchange rates you maintain'], outputs: ['Cash position', 'Stress test results', 'Exposure reports'],
    modules: ['tr-position', 'tr-holdings', 'tr-exposure', 'liquidity-risk'], related: ['cash-flow-runway', 'debt-covenants'],
  },
  {
    slug: 'debt-covenants', title: 'Debt and covenant analysis',
    summary: 'Debt facilities with computed or lender-provided repayment schedules, interest accruals, covenant tests and debt service cover.',
    who: ['CFOs', 'Treasurers', 'Lenders\' reporting teams'], problem: 'Covenant breaches and repayment peaks are missed when schedules live in spreadsheets.',
    inputs: ['Facility terms or the lender\'s schedule', 'Drawdowns and repayments'], outputs: ['Amortisation schedules', 'Covenant compliance', 'Debt service cover ratios'],
    modules: ['debt-financing', 'tr-covenants'], related: ['treasury-liquidity', 'cash-flow-runway'],
  },
  {
    slug: 'peer-benchmarking', title: 'Peer benchmarking',
    summary: 'Compare the company\'s ratios and multiples with peer figures you enter or comparable companies you select, each labelled with its source.',
    who: ['Financial analysts', 'Corporate finance teams'], problem: 'Benchmarks without stated sources cannot be relied on.',
    inputs: ['Peer figures with a source note', 'Comparable company data you provide'], outputs: ['Peer comparison per ratio', 'Comparable multiples'],
    modules: ['comps'], related: ['ratio-analysis', 'valuation-dcf'],
    dependsOn: 'FinAI Suite does not supply market data: peer figures come from you or a provider you hold a licence with.',
  },
  {
    slug: 'valuation-dcf', title: 'Valuation and DCF',
    summary: 'Discounted cash flow, cost of capital, comparable companies, precedent transactions and LBO models, blended into a valuation range.',
    who: ['Corporate finance teams', 'Investment banking and advisory teams', 'CFOs'], problem: 'Valuation work scattered across files lacks a consistent, reviewable method.',
    inputs: ['Forecast cash flows', 'Cost of capital inputs', 'Comparable and precedent data you provide'], outputs: ['Valuation by method', 'Sensitivity tables', 'Football field'],
    modules: ['valuation', 'dcf', 'wacc', 'precedents', 'lbo'], related: ['financial-modelling', 'mna-deals'],
    dependsOn: 'Cost of capital and market inputs are entered by you; none is estimated by the software.',
  },
  {
    slug: 'mna-deals', title: 'M&A and deal analysis',
    summary: 'Deal pipeline, due diligence, merger models and pitchbooks linked to the valuations behind them.',
    who: ['Corporate development', 'Advisory teams'], problem: 'Deal information and analysis drift apart across documents.',
    inputs: ['Deal records', 'Valuation models', 'Diligence findings'], outputs: ['Pipeline and diligence tracking', 'Merger analysis', 'Pitchbooks'],
    modules: ['deals', 'mna', 'due-diligence', 'merger', 'pitchbooks'], related: ['valuation-dcf'],
  },
  {
    slug: 'financial-reports', title: 'Financial reports',
    summary: 'A report builder over sixteen sources with calculated fields, filters, grouping, comparatives and drill-down; report packs with commentary; scheduled delivery by email.',
    who: ['Finance managers', 'Chartered Accountants', 'Boards and lenders\' reporting'], problem: 'Recurring reports rebuilt by hand each month are slow and error-prone.',
    inputs: ['Any report source: statements, ledger, sub-ledgers, treasury, planning, ratios, risks'],
    outputs: ['Saved reports and templates', 'Excel, CSV, PDF and PowerPoint', 'Scheduled email delivery'],
    modules: ['custom-reports', 'rep-packs', 'rep-schedules'], related: ['financial-statements'],
    dependsOn: 'Scheduled email delivery needs an email provider configured for the installation.',
  },
  {
    slug: 'ai-copilot', title: 'AI Copilot',
    summary: 'Ask questions about the company\'s figures; answers are grounded in the calculation engine\'s results and say which figures they used.',
    who: ['CFOs', 'Finance managers', 'Analysts'], problem: 'Finding and explaining a figure means navigating many reports.',
    inputs: ['The company\'s posted data and calculation results'], outputs: ['Answers with the figures and sources used'],
    modules: ['ai-cfo'], related: ['financial-statements', 'ratio-analysis'],
    dependsOn: 'Needs an AI provider configured for the installation. Without one, the assistant says it is unavailable rather than answering.',
  },
  {
    slug: 'workflow-approvals', title: 'Workflow and approvals',
    summary: 'Maker-checker on journals, approval steps by role and amount, delegation, escalation, withdrawal, close checklists and an immutable audit trail.',
    who: ['Controllers', 'Audit firms', 'CFOs'], problem: 'Approvals by email leave no reliable record of who approved what.',
    inputs: ['Approval policies by role and amount'], outputs: ['Approval inbox and history', 'Close status', 'Audit log'],
    modules: ['approval-flows', 'close-checklist', 'close'], related: ['financial-reports'],
  },
  {
    slug: 'data-imports', title: 'Data imports and integrations',
    summary: 'Upload trial balances, ledgers and statements (Excel, CSV, PDF with selectable text), map lines to accounts with review, or connect an accounting system.',
    who: ['Chartered Accountants', 'Finance managers'], problem: 'Re-keying figures from other systems introduces errors and delays.',
    inputs: ['Excel, CSV or PDF files', 'Credentials for supported accounting systems'], outputs: ['Posted, mapped journals with their source', 'Import history and validation results'],
    modules: ['statement-upload', 'data-imports', 'data-tb-import', 'data-gl-import', 'int-pdf', 'account-mapping'], related: ['financial-statements'],
    dependsOn: 'Each accounting-system connection needs that provider\'s credentials; see Integrations for the status of each.',
  },
];

export interface Service { slug: string; title: string; summary: string; features: string[]; detail: string }

/** What the software does in each area. FinAI Suite is software: none of this is professional or regulated advice. */
export const SERVICES: Service[] = [
  { slug: 'financial-analysis-reporting', title: 'Financial analysis and reporting', summary: 'Statements, ratios, trends and reports from the ledger.', features: ['financial-statements', 'ratio-analysis', 'common-size-trend', 'financial-reports'], detail: 'The software prepares statements and analysis from your posted data and shows how each figure was calculated. Interpreting them for decisions remains with you and your advisers.' },
  { slug: 'fpa', title: 'Financial planning and analysis', summary: 'Budgets, forecasts, models and variance.', features: ['forecasting-budgeting', 'financial-modelling', 'variance-analysis'], detail: 'Plans are versioned and approved inside the software and compared with actuals as periods close.' },
  { slug: 'cash-treasury', title: 'Cash flow and treasury analysis', summary: '13-week cash forecast, liquidity and debt.', features: ['cash-flow-runway', 'treasury-liquidity', 'debt-covenants'], detail: 'Forecasts are built from open items and contracts in the system, so each line can be traced to its source.' },
  { slug: 'modelling-valuation', title: 'Financial modelling and valuation', summary: 'DCF, comparables, precedents and LBO.', features: ['valuation-dcf', 'financial-modelling', 'peer-benchmarking'], detail: 'Valuation tools apply the inputs you provide; the software does not supply market data or opinions of value.' },
  { slug: 'performance-risk', title: 'Business performance and risk analysis', summary: 'Ratios, scores, anomalies and risk registers.', features: ['ratio-analysis', 'variance-analysis'], detail: 'Risk registers, anomaly checks and credit scores help you see issues; they are not a credit rating or an audit opinion.' },
  { slug: 'process-automation', title: 'Finance process automation', summary: 'Approvals, recurring journals, close checklists and scheduled reports.', features: ['workflow-approvals', 'financial-reports'], detail: 'Routine steps run on schedules you set, with every action recorded in the audit log.' },
  { slug: 'data-integration', title: 'Financial data integration', summary: 'File imports and accounting-system connections.', features: ['data-imports'], detail: 'Imported lines are mapped to your chart of accounts with a review step before they post.' },
  { slug: 'ai-insights', title: 'AI-assisted financial insights', summary: 'Questions answered from your own figures.', features: ['ai-copilot'], detail: 'Answers use the calculation engine\'s figures and name them; the assistant is unavailable until an AI provider is configured.' },
];

export interface Solution { slug: string; title: string; audience: string; workflow: string[]; uses: string[]; features: string[] }

export const SOLUTIONS: Solution[] = [
  { slug: 'cfos', title: 'For CFOs and finance leaders', audience: 'Finance leaders who need a current, defensible view of performance, cash and risk.',
    workflow: ['Close the period with approvals and a close checklist', 'Review statements, ratios and variances', 'Check the 13-week cash forecast and covenants', 'Share a report pack with the board'],
    uses: ['Monthly performance review', 'Cash and liquidity oversight', 'Board and lender reporting'], features: ['financial-statements', 'cash-flow-runway', 'debt-covenants', 'financial-reports', 'workflow-approvals'] },
  { slug: 'chartered-accountants', title: 'For Chartered Accountants and accounting firms', audience: 'Firms that prepare and review accounts for several client companies.',
    workflow: ['Create a company per client', 'Upload the trial balance or statements and confirm the mapping', 'Prepare statements and ratio analysis', 'Export reports for the client'],
    uses: ['Statement preparation from client data', 'Ratio and variance review', 'Multi-company client portfolios'], features: ['data-imports', 'financial-statements', 'ratio-analysis', 'financial-reports'] },
  { slug: 'fpa-teams', title: 'For FP&A teams', audience: 'Teams that own budgets, forecasts and performance analysis.',
    workflow: ['Build the budget from actuals and drivers', 'Approve and lock the version', 'Track variance and forecast accuracy each month', 'Re-forecast with scenarios'],
    uses: ['Annual budget', 'Rolling forecast', 'Scenario planning'], features: ['forecasting-budgeting', 'financial-modelling', 'variance-analysis'] },
  { slug: 'financial-analysts', title: 'For financial analysts', audience: 'Analysts assessing performance, credit quality or value.',
    workflow: ['Load the company\'s statements', 'Run ratios, trends and scores', 'Compare with peers you source', 'Value the business by several methods'],
    uses: ['Credit assessment', 'Equity and valuation analysis', 'Peer comparison'], features: ['ratio-analysis', 'common-size-trend', 'peer-benchmarking', 'valuation-dcf'] },
  { slug: 'smes', title: 'For SMEs and business owners', audience: 'Owners who want to understand profit, cash and runway without building spreadsheets.',
    workflow: ['Upload your accounts or connect your accounting system', 'See profit, cash and key ratios', 'Check runway and upcoming payments', 'Ask questions in plain language'],
    uses: ['Understanding profitability', 'Cash planning', 'Preparing for lenders'], features: ['financial-statements', 'cash-flow-runway', 'ai-copilot'] },
  { slug: 'multi-company', title: 'For multi-company finance teams', audience: 'Groups and portfolios with several legal entities and currencies.',
    workflow: ['Set up each company with its currency and calendar', 'Record intercompany transactions', 'Consolidate with translation and eliminations', 'Report per company and for the group'],
    uses: ['Group consolidation', 'Intercompany reconciliation', 'Entity comparison'], features: ['financial-statements', 'financial-reports', 'workflow-approvals'] },
];

export interface Industry { slug: string; title: string; summary: string; uses: string[]; features: string[] }

/** Uses that the general-purpose features support. No industry-specific regulatory compliance is claimed. */
export const INDUSTRIES: Industry[] = [
  { slug: 'professional-services', title: 'Professional services', summary: 'Project profitability, utilisation of working capital and cash timing for firms that bill time and fees.', uses: ['Project revenue and margin', 'Receivables ageing and collections', 'Cash forecasting from open invoices'], features: ['financial-statements', 'cash-flow-runway', 'variance-analysis'] },
  { slug: 'manufacturing', title: 'Manufacturing', summary: 'Inventory valuation, working capital and margin analysis for businesses that hold stock.', uses: ['Inventory valuation and shortfall to net realisable value', 'Working capital cycle', 'Budget against actual by cost line'], features: ['ratio-analysis', 'variance-analysis', 'financial-reports'] },
  { slug: 'retail-distribution', title: 'Retail and distribution', summary: 'Margin, stock and supplier-payment timing for trading businesses.', uses: ['Gross margin trends', 'Payables timing in the cash forecast', 'Stock and working capital ratios'], features: ['common-size-trend', 'cash-flow-runway', 'ratio-analysis'] },
  { slug: 'technology-saas', title: 'Technology and SaaS', summary: 'Burn, runway and planning for growing software businesses.', uses: ['Cash runway', 'Rolling forecasts and scenarios', 'Valuation for fundraising'], features: ['cash-flow-runway', 'forecasting-budgeting', 'valuation-dcf'] },
  { slug: 'nonprofits', title: 'Nonprofits and social-impact organisations', summary: 'Budget control and cash visibility for organisations working to grants and budgets.', uses: ['Budget against actual', 'Cash planning around funding receipts', 'Reports for boards and funders'], features: ['variance-analysis', 'cash-flow-runway', 'financial-reports'] },
];

export const FAQ: { q: string; a: string }[] = [
  { q: 'Where do the figures come from?', a: 'From journals posted in FinAI Suite: entered directly, posted from invoices and bills, imported from files, or synchronised from a connected accounting system. Every report figure can be traced back to its source lines.' },
  { q: 'Is FinAI Suite financial advice?', a: 'No. FinAI Suite is software that calculates and presents your financial information. It does not provide investment, tax, legal or other regulated advice.' },
  { q: 'Can I try it before paying?', a: 'If the installation offers a trial plan, its length is shown on the pricing page and starts when you create your organisation. The pricing page shows exactly what is configured.' },
  { q: 'Can I manage several companies?', a: 'Yes. An organisation can hold several companies, each with its own currency, fiscal calendar and accounting standard, up to the limit of its plan.' },
  { q: 'Which accounting systems can I connect?', a: 'The Integrations page lists each connector with its current status. File uploads (Excel, CSV and PDF with selectable text) work without any setup.' },
  { q: 'Does the AI see my data?', a: 'Only when an AI provider is configured by your installation and you ask a question. Answers are grounded in the calculation engine\'s figures, and the assistant is unavailable when no provider is configured.' },
  { q: 'How is access controlled?', a: 'Each person has roles that grant specific permissions, optionally per company. Postings follow maker-checker rules, optional two-step verification and single sign-on are supported, and actions are recorded in an audit log.' },
  { q: 'What happens to my data if I cancel?', a: 'Cancellation takes effect at the end of the paid period. Data handling after that is governed by the Terms of Service and Privacy Policy of the operator of this installation.' },
];

export const SITE_NAV = [
  { href: '/features', label: 'Features' },
  { href: '/solutions', label: 'Solutions' },
  { href: '/services', label: 'Services' },
  { href: '/connectors', label: 'Integrations' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/resources', label: 'Resources' },
];

export const FOOTER = [
  { title: 'Product', links: [['/features', 'Features'], ['/connectors', 'Integrations'], ['/pricing', 'Pricing'], ['/security', 'Security']] },
  { title: 'Solutions', links: [...SOLUTIONS.map((s) => [`/solutions/${s.slug}`, s.title.replace(/^For /, '')]), ['/industries', 'Industries']] },
  { title: 'Company', links: [['/about', 'About'], ['/services', 'Services'], ['/careers', 'Careers'], ['/contact', 'Contact']] },
  { title: 'Resources', links: [['/resources', 'Resources'], ['/insights', 'Insights'], ['/faq', 'FAQ']] },
  { title: 'Legal', links: [['/privacy', 'Privacy Policy'], ['/terms', 'Terms of Service'], ['/cookies', 'Cookie Policy']] },
] as const;

export const bySlug = <T extends { slug: string }>(list: T[], slug: string) => list.find((x) => x.slug === slug);
