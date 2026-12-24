# Dashmize Hotels — Frontend release

This is the static frontend for https://hotel.dashmize.in/. The approved sign-in and portal design, existing modules and browser-storage schema are retained. No build or npm installation is needed for deployment.

## Deploy to GitHub Pages

1. Extract the ZIP. Open the extracted folder.
2. In your existing hotel frontend repository, back up the previous release. Upload the **contents** of this folder to the Pages publishing branch/folder, including `.nojekyll`, `assets`, `login` and `signup`. Keep your existing custom-domain configuration (and existing CNAME file, if applicable).
3. In Settings → Pages, verify the publishing branch and custom domain. This release does not change the domain or DNS.
4. Once published, open the root page, /login/ and /signup/. Test the portal with fictional data only.
5. In Google Search Console, verify your property and submit https://hotel.dashmize.in/sitemap.xml. Google chooses whether and when to show Login and Sign Up sitelinks; they cannot be guaranteed.

## Source map

- `index.html`: shared markup and ordered script/style references.
- `login/index.html`, `signup/index.html`: separately crawlable account routes. Regenerate them after editing root markup with `python tools/build_auth_pages.py`.
- `assets/css/`: numbered, module-specific stylesheets; the final release refinements live in `34-invoice-and-access-final.css`.
- `assets/js/`: numbered JavaScript modules. The filenames describe their responsibilities; retain the existing load order because older modules share functions and later modules extend earlier implementations.
- `assets/js/24-invoice-branding-and-helpers.js`: invoice layout helpers, GST supply state and amount in words.
- `assets/js/26-expense-workspace-and-invoice-pdf.js`: invoice PDF and expense workspace.
- `assets/js/35-bulk-invoice-and-vendors.js`: bulk invoice download and vendor entry.
- `assets/js/36-user-access.js`: invitation request and account access UI.
- `assets/img/`, `assets/fonts/`: local images, logo, dashboard showcase frames, Inter font and favicon assets.
- `config.js`: public frontend integration configuration. Never store a secret here.
- `robots.txt`, `sitemap.xml`: crawl guidance; page metadata and canonical URLs are supplied in HTML.

## Backend integration — required before handling real hotel data

GitHub Pages only serves static files. This release retains the browser-only demo login and local data; it is not a secure production PMS. Do not store real guest IDs, documents, payment data or passwords in the demo. Connect authenticated backend access, secure storage, role enforcement, OAuth, password-reset emails, payment and GST services before onboarding customers.

The invitation preview and local generation of new invitation URLs have been removed. Set `window.DASHMIZE_CONFIG.invitationEndpoint` in config.js to the authenticated HTTPS invitation endpoint. The frontend POSTs email, name, designation, role, permissions and hotel label. The server must validate the authenticated session, derive the organisation and owner authorization itself (never trust browser-provided role/organisation), validate input, enforce CSRF protection, rate-limit and deduplicate requests, create a time-limited single-use invitation, and dispatch the email. Return JSON `{"deliveryStatus":"sent"}` only after confirmed dispatch; return an appropriate non-2xx response for errors. The frontend keeps unsent requests pending and supports retry. Existing local legacy invitation links are only for migration; production acceptance must be implemented and verified server-side. Deactivation/reactivation also needs server-side enforcement, session revocation and auditing.

## Invoice configuration

In Administration → Business Settings set the company's logo, bank details, GSTIN and property state/UT. New invoices record the place of supply using the property's state (not a guest's address), falling back to the valid supplier GSTIN state code if the property state is not set. Where the explicit property state conflicts with the GSTIN state, review the transaction before issuing an invoice. Historic invoices without saved place-of-supply data should be reviewed. GST rate and treatment logic is otherwise unchanged; confirm tax configuration with the business's tax professional. The Dashmize template uses blue primary headers and soft yellow secondary headers; A4 PDF pages use 300 DPI, and the invoice includes the amount in words.

## Verification

Run `python tools/smoke_check.py` for local asset and route checks. JavaScript syntax, invoice amounts, generated A4 PDF and bulk ZIP, required vendor inputs, invitation API success/failure states and account deactivation/reactivation logic were tested separately. Full browser regression, real email delivery, production authentication, and Google indexing require staging/backend testing.
