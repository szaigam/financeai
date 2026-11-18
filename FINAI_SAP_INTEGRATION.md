# FinAI Suite: SAP integration

SAP deployments differ (S/4HANA Cloud, S/4HANA on premise, ECC), so the integration is an OData client configured per
connection, not a fixed product connector.

| Item | State |
|---|---|
| Method | OData V2 and V4 services the customer exposes (for S/4HANA, the released general ledger, customer and supplier APIs), with basic or token authentication. BAPI/RFC needs customer middleware publishing OData or files; scheduled exports go through the file import |
| Configuration | Service URL, entity set per dataset (`source_config.entity_set`), `$select` and `$filter` per connection, so a deployment's own names are used rather than assumed |
| Datasets read | General ledger accounts (`GLAccount`), customers (`Customer`), suppliers (`Supplier`), journal entry items (`AccountingDocument`, lines joined into one journal by document, debit or credit from `DebitCreditCode`) |
| Incremental sync | `LastChangeDateTime` in `$filter` |
| Paging | `$top` 1000 with `$skip`, or the service's next link (`__next` / `@odata.nextLink`) |
| Mapping | Company code, GL account and dimension values to FinAI accounts and dimensions through value maps; journals post through approval |
| Tests | `connectors.test.ts`: OData V2 journal items read across pages and joined into one journal |

Not read yet: SAP's financial statement and trial balance reports, cost centre and profit centre master data as
dimensions, and vendor and customer open items as sub-ledger documents. Each needs the customer's service and a dataset
row.

Verification: BLOCKED. No authorised SAP system has been connected.
