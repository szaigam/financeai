# FinAI Suite – Third-Party Integrations & Connectors Register

## 1. Overview
This register documents all supported third-party integrations, connectors, banking rails, payment gateways, and external data feeds within FinAI Suite. Every integration follows strict architectural guidelines:
- **Zero Raw Data Stored in Logs:** Secrets, private keys, and authorization headers are never logged or exposed in API responses.
- **Tenant Isolation:** All third-party tokens and credentials are encrypted using AES-256 (`DATA_ENCRYPTION_KEY`) and scoped by `tenant_id`.
- **Deterministic Reconciliation:** External transactions pass through the double-entry accounting engine and require maker-checker sign-off for ledger posting.

---

## 2. Payment Gateways & Billing Rails

| Provider | Purpose | Authentication | Supported Currencies | Status | Webhook Verification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Stripe** | Global subscription billing, checkout sessions, invoice payments | API Secret Key (`STRIPE_SECRET_KEY`) | Global (USD, EUR, GBP, CAD, AUD, JPY, etc.) | **Production Ready** | Raw body HMAC-SHA256 signature validation via `Stripe-Signature` |
| **Razorpay** | India & SE Asia subscription billing, payment links | Key ID + Secret (`RAZORPAY_KEY_SECRET`) | INR, USD, SGD, AED, etc. | **Production Ready** | Raw body HMAC-SHA256 signature validation via `X-Razorpay-Signature` |
| **FakePay** | Local development & offline end-to-end testing adapter | In-memory configuration | All ISO currencies | **Active (Test Mode)** | Deterministic test event simulator |

---

## 3. ERP & Accounting Software Connectors

| System | Connection Method | Ingestion Mode | Data Entities | Security & Retry Policy |
| :--- | :--- | :--- | :--- | :--- |
| **SAP S/4HANA & ECC** | OData V2 REST API | Incremental batch sync & webhook listeners | General Ledger journals, line items, cost centers, profit centers | Exponential backoff retry on 5xx; fail-fast on 401/403 |
| **Tally ERP 9 / TallyPrime** | HTTP XML Request-Response / XML Export | File upload & direct local agent sync | Ledgers, vouchers, outstanding receivables/payables | Signed XML parsing, schema validation, debit/credit parity check |
| **Zoho Books** | OAuth 2.0 REST API | Paginated cursor sync | Chart of accounts, contacts, customer invoices, bills, journals | Refresh token rotation, rate-limit throttling (100 req/min) |
| **Generic CSV / XLSX** | Streaming multi-sheet file parser | Direct manual / scheduled ingestion | Trial balances, multi-year financial statements, bank statements | Formula injection neutralisation, exact decimal numeric casting |

---

## 4. Banking & Cash Management Connectors

| Provider / Protocol | Purpose | Frequency | Supported Formats | Audit Controls |
| :--- | :--- | :--- | :--- | :--- |
| **Open Banking / Plaid** | Automated bank feed synchronization | Hourly / Daily intraday | MT940, CAMT.053, OFX, Plaid Transaction API | Auto-matching against posted cash books; unmatched item exception log |
| **SWIFT / Host-to-Host** | Corporate treasury statement retrieval | End-of-Day (EOD) | BAI2, CAMT.053 XML | Immutability lock on parsed statement lines; foreign exchange variance tracking |

---

## 5. Analytics & BI Distribution Feeds

| Service | Mechanism | Access Control | Data Shared |
| :--- | :--- | :--- | :--- |
| **Microsoft Power BI** | OData REST endpoint | Current bearer token authentication | Certified posted balances, summary financial measures |
| **Google Sheets** | REST API range exporter | API Key / OAuth 2.0 | Read-only financial models, DCF schedules, budget variances |

---

## 6. AI Intelligence & Model Runtimes

| Model Runtime | Provider / Engine | Hosting Model | Latency / Security SLA |
| :--- | :--- | :--- | :--- |
| **FinAI-PIP (Default)** | Self-Hosted Qwen 2.5 7B Instruct (GGUF Q4_K_M) | Local enterprise microservice (`services/ai`, port 8002) | 100% on-premises / private VPC, zero external data leakage |
| **Anthropic Claude** | Cloud API (`claude-opus-5-5`, `claude-sonnet-4-5`) | Managed API via `@anthropic-ai/sdk` | High-complexity reasoning with server-side fallback betas |
| **Google Gemini** | Cloud API (`gemini-2.0-flash`, `gemini-1.5-pro`) | Managed API | Multimodal ingestion & fast document parsing |
