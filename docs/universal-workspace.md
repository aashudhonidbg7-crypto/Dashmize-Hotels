# Universal workspace release

- Common grid spacing, frozen headers, arrow pagination (50/100/300/500), compact filter dialogs, and top action ribbon. Dashboard layout is unchanged.
- Report category menus expose existing report queries and filtered Excel/CSV/print-to-PDF output; no new statutory filing or Tally connection is claimed. Compliance details remain accessible via an information control.
- Compact upload picker, upload progress and confirmed results; review remains wider for document extraction.
- Vendor/stock/menu/room/guest bulk grids support manual entries, spreadsheet paste, XLSX or CSV imports, Excel templates, 100 records per transaction. Validation and existing authenticated commands prevent partial success.
- Vendor details and optional vendor bill lines/due dates are persisted by migration `20261229193850_structured_vendor_bill_forms.sql`. Amounts use integer paise. Supplier bills do not change inventory nor execute payments.
- The migration was applied to Supabase and tested in a rolled-back synthetic tenant transaction (vendor/bill metadata, duplicate protection, atomic bulk save, access checks, no stock movement).
- OTP and AI extraction tests are mock-based; provider delivery and the paid extraction service require live verification separately. No AI billing setup was changed.
- All JavaScript syntax checks and unit suites passed. Authenticated visual browser testing was not available in this environment.
