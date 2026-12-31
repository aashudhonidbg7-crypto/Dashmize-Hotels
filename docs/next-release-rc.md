# Dashmize Hotels — release candidate (31 December 2026)
Release candidate verification record. Production promotion is gated on successful regression checks and backend migration.

1. Sticky select-all corner uses the shared header background and elevated stacking order.
2. First/last name fields use the signup form's height, padding, border and layout.
3. Retain the approved shared inset register layout and white theme; no booking action-column freezing. Existing shared layout contracts remain.
4. Grid-cell arrow keys and `<` / `>` move between rows. Escape clears cell focus; native dialogs retain their own dismiss behaviour.
5. Infer floor from numeric room number (101 → 1; 201 → 2) only until manually overridden.
6. One next control cycles Room → Restaurant → Banquet → Room.
7. State → district → city selects depend on prior fields. Choices currently use previously saved guest locations and a hook for verified directory data. All-India official directory and full geographic validation are not yet populated. Manual fallback is preserved.
8. Compact advance receipt dialog with UTR / Transaction ID / Reference ID, actual required marker, aligned buttons.
9. Candidate owner settings for included guests, per-stay/per-night extra rate, early arrival rate and cutoff; preview based on planned arrival time, server checks and per-booking charge snapshots. Older bookings without snapshots preserve manual entry. Imports and document-review reservations still require explicit treatment for policy-based charges.
10. Expandable extra guest name, phone, address, ID type and last four characters with separate tenant-protected storage. Full ID numbers and document-file uploads remain disabled until private storage, access and retention are implemented/tested.
11. Create an item directly from an F&B order; select existing category/unit and use configured tax; preserve order draft.
12. Menu import detects columns internally, shows mapping and all data rows for review; populated unmapped columns require explicit confirmation and can be inspected. Categories/units suggest active catalog entries; new values require confirmation and use the existing transactional menu bulk command. Current file support XLSX/CSV, 100 rows per batch; no formula execution or silent worksheet selection.
13. Candidate booking and KOT imports use internal header detection, saved mappings (hotel+type), editable row preview, external source references, atomic server command, duplicate prevention and current master rates. Scope is new confirmed bookings from today onward and current pending KOTs. Historical/billed/paid records must not become new revenue; a separately designed history migration is still needed. Unmapped columns are shown for explicit review but not persisted. No claim of support for every third-party format.

## Release gates and known follow-ups
- Run migration `20261231103000_excel_imports_rc.sql` on a separate UAT project after earlier migrations. Check the live dispatcher definition matches the candidate base; never overwrite an independently updated function.
- Run `tests/excel-imports-rc-rollback.sql` and all prior SQL rollback tests on UAT; test cross-tenant access and staff role permissions, stale template mappings, invalid rows, transaction rollback, and unknown response/idempotency.
- Run all browser tests with a functioning Chromium installation, then review the real UI at supported screen sizes, including signup, sticky checkbox header, nested dialogs and form layouts. 
- Verify official India location coverage, secure companion document handling, and historical data migration before claiming those features complete.

## Verification performed
- 15 JavaScript unit suites; four Chromium browser suites (mock Supabase transport); 33 migrations applied from scratch and nine rollback test suites run in an isolated PostgreSQL-compatible PGlite instance. No real customer data was used.
- Added a stale-client guard for edits to bookings with companion details.
- Production migration and deployed asset checks are handled separately from the local tests.
