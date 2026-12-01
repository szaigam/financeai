# FinAI Suite — Integration Status

Date: 2026-12-01. Status is taken from the running system (`GET /api/connections/catalog`, `GET /api/connections`), not
from intent.

## Original condition

A central connector framework already existed (`apps/api/src/modules/connectors/`): one registry of connector types
(`connector_types`, `integration_catalog`), OAuth 2.0 authorisation with signed state and a callback
(`GET /connections/oauth/callback`), encrypted credential storage, token refresh, scheduled and manual sync, incremental
sync, webhook intake (`connector_webhook_events`, `connector_webhook_deliveries`), a Power BI feed with a revocable
token, and disconnect that forgets credentials. It was not re-implemented.

## Work performed this phase

- Verified the framework end to end against the code: every connector screen call maps to a backend route
  (`npm run audit`: 0 calls without a route), and the OAuth callback and Power BI feed are the only public endpoints,
  both refusing requests without a valid state or feed token (`npm run verify:security`).
- No connection exists in the database (`GET /api/connections` returns `[]`), so no provider is shown as connected.

## Status by provider

| Provider | Category | Authentication | Framework | Live connection | What unblocks it |
|---|---|---|---|---|---|
| Zoho Books | Accounting | OAuth 2.0 (5 data centres) | Built | None | Register an app in the Zoho API console; set `ZOHO_CLIENT_ID` and `ZOHO_CLIENT_SECRET` in `.env` (or enter them on the connection); authorise |
| QuickBooks Online | Accounting | OAuth 2.0 | Built | None | Intuit developer app (sandbox company available); enter its client id and secret on the connection (no platform-wide setting); authorise |
| Xero | Accounting | OAuth 2.0 | Built | None | Xero developer app (demo company available); enter its client id and secret on the connection; authorise |
| SAP | Accounting | Basic over OData | Built | None | An SAP system with an OData service and a technical user |
| TallyPrime | Accounting | Local XML server | Built | None | Tally running with its XML server reachable from the API host |
| Google Sheets | Analytics | OAuth 2.0 | Built | None | Google Cloud OAuth client and consent screen; set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; authorise |
| Power BI | Analytics | Feed token | Built | None | Issue a feed token in Integrations; point Power BI at the feed URL |
| Excel / CSV / PDF files | Import | Upload | Built and usable | n/a | Nothing: upload works today |
| Market data (rates, FX, equities) | Market | API key | Built | None | A licensed market-data provider and its API key |
| Banking / open banking | Banking | — | Not built | — | Choose a provider licensed in India (Account Aggregator framework) and obtain sandbox access |
| GST / VAT filing | Tax | — | Not built | — | A GST Suvidha Provider (GSP) contract and sandbox |
| Email delivery | Communication | API key | Built (SendGrid, Resend) | None | Configure a provider in Super Admin → Email; SMTP and SES are refused with a clear message |
| Identity (SSO / OIDC) | Identity | OIDC | Built | None | Register FinAI with the identity provider; enter issuer, client id and secret in Organisation settings |

## Not done, and why

- No sandbox integration was exercised: none of the providers' credentials, developer apps or sandboxes are available
  in this environment. Marking any of them "integrated" would be false.
- Bank and GST adapters are not built. Both depend on a commercial choice (which Account Aggregator / GSP) that must be
  made first; building an adapter for an unchosen provider would be guesswork.
- Provider API documentation, commercial terms and country availability were not re-verified online in this phase.
