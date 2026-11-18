# FinAI Suite: Tally / TallyPrime integration

| Item | State |
|---|---|
| Methods | Live: Tally's XML-over-HTTP interface (port 9000 by default) reached through the customer's own gateway address. File: an XML export from Tally uploaded to the connection (`settings.mode = file`). Excel/CSV exports go through the file import |
| Company selection | The connection names the Tally company (`SVCURRENTCOMPANY`); the test lists the companies the Tally instance holds |
| Datasets read | Ledgers with their groups (`Ledger`: NAME, PARENT, GUID, ALTERID), debtors (`Sundry Debtors`), creditors (`Sundry Creditors`), vouchers with all ledger entries (`Voucher`: date, number, type, narration, entries) |
| Signs | Tally's negative-is-debit convention is converted to debit and credit |
| Incremental sync | `ALTERID`, Tally's change counter |
| Mapping | Tally ledger names to FinAI accounts through value maps, before anything is committed; vouchers post as journals through approval |
| Duplicate prevention | GUID fingerprints per connection and dataset |
| Private addresses | A Tally gateway on a private network address is refused unless the platform allows it, so a connection cannot probe internal hosts |
| Tests | `connectors.test.ts`: ledgers, debtors and vouchers over XML with Tally signs; the same from an exported XML file |

Not read yet: Tally's trial balance, profit and loss, balance sheet and ledger reports as reports (the ledger itself is
rebuilt from vouchers), and GST details on vouchers.

Verification: BLOCKED. No authorised Tally instance or customer export has been run end to end.
