# Invoice verification changes

Final payment totals now use `Decimal.eq` in PDF–XML, XML–portal and Connector identity comparisons, including bill snapshots. A difference of 1 VND fails reconciliation. Existing tolerances for intermediate line, subtotal and tax calculations and purchase-bill rounding remain unchanged.

XML extraction automatically runs independent backend XMLDSig verification for primary XML uploads, optional XML previews/uploads, and XML replacement. Results are stored with extraction metadata and XML-reference extras, so replacement overwrites signature results and increments the existing XML version. Existing portal checks remain historical and are excluded from the active result by version/hash. Pending Connector sessions expire on replacement.

The verifier uses `xml-crypto` 6.4 and `@xmldom/xmldom`. Every signature gets a separate verifier and all references, digest values, SignedInfo canonicalization and signature values must validate. Coverage requires a verified reference to the single actual DLHDon or its ancestor. Signatures over unrelated nodes cannot authenticate invoice data. Duplicate IDs, multiple invoice nodes, wrong signature namespaces, DTD/entities, remote/XPointer references and arbitrary transforms are rejected. The profile allows local fragment/whole-document references, C14N 1.0 and exclusive C14N (with/without comments), enveloped signatures, RSA SHA-1/SHA-256/SHA-512 and corresponding supported digests. Other algorithms/transforms report unsupported; missing certificate reports unverified. Seller and Tax Authority roles reflect XML placement, not independently authenticated signer identity.

`status`/`integrity` distinguish valid, invalid, unsigned, unsupported and unverified. Valid means cryptographic data integrity only. Embedded certificates supply verification keys, never trust anchors. Certificate date validity is reported separately. Certificate chain trust, signer authorization and CRL/OCSP revocation remain unverified; no remote certificate/key/reference retrieval occurs. The legacy aggregate `digital_signature_verified` remains false because trust/revocation have not been established. No result claims full verification. Existing stored files are not backfilled; replacing/reuploading runs the new verifier.

Connector still reads the DOM passively after user interaction. Notifications distinguish NOT_FOUND (“Không tồn tại hóa đơn”), CAPTCHA_REJECTED, NETWORK_ERROR and UNAVAILABLE. Failures without invoice grids require explicit session ID and XML-hash binding from the tab-bound background session, and pass existing version/hash, expiry, transaction lock and replay checks. Portal results require the exact HTTPS portal origin. Failures are stored as source checks with their own outcome and never generate a company success or portal reconciliation success. A portal network failure and a failure sending a result to SmartBill remain distinguishable. A captured portal failure completes its single-use session; the user can create a fresh session to retry manually. No CAPTCHA solving, portal API replay, access bypass or new browser permissions were added.

The Vietnamese UI shows backend XML integrity separately from portal-reported signature details and PDF–XML reconciliation. Required portal fields that are absent or merely echoed from XML cannot produce a VERIFIED reconciliation summary. PDF extraction, optional purchase bills, review states and the three Workspace tabs are preserved.

## Automated evidence

All fixtures in the added regressions are synthetic. Test-only self-signed keys/certificates under `server/test/fixtures/signatures` are public fixtures and must never be used outside tests.

- `npm test`: **63 passed, 1 integration test skipped** (run separately below); server unit tests, signature/digest/coverage/security cases, exact totals and existing PDF/bill regressions. Integration is separately enabled against the test database.
- `node scripts/run-integration.mjs /tmp/smartbill-db-test.env`: **passed**, real isolated PostgreSQL 17 API test, including portal failure outcomes, incorrect failure binding, valid signed replacement, tampered replacement and invalidation of old portal results/sessions.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/smartbill-playwright node --test extension/test/parser.test.mjs`: **9 passed**, nine extension tests, including real Chromium DOM notifications, tab/window isolation, bound sessions and network transfer failure.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/smartbill-playwright node scripts/check-browser.mjs /tmp/smartbill-db-test.env`: **passed**, full Chromium workflow with synthetic PDF/XML, separate Vietnamese signature integrity/trust results, XML replacement, reconciliation, optional bill, review, mobile and authentication.
- `npm run build`: production build passes; Vite retains its large-chunk advisory.

Portal responses are synthetic browser/API fixtures, not live Tax Portal attestations. DOM capture remains client-provided evidence (`authenticatedApi: false`) and depends on portal markup. If a browser/network failure prevents the portal content script from running or no recognizable notification is displayed, no portal result can be captured; it must remain unavailable. Trust-chain and revocation verification require a separately configured authoritative trust/revocation policy. Unsupported profiles fail closed rather than guessing transforms.

The final workspace-wide `npm audit --json` reports **17 dependency findings (1 critical, 10 high, 6 moderate)** in the existing application/toolchain dependencies, including Vite and PDF.js. Dependency-wide upgrades were not included in this verification change. The newly added XMLDSig packages are not listed in that audit report. This audit is separate from the passing functional regressions and remains an outstanding maintenance limitation.

## Viettel reference compatibility and concise signature wording

The original Viettel invoice was rejected before digest/signature verification: its same-document reference points to a digit-leading UUID (`#2918dc62-0279-4acc-9f19-1886202a2bf5`), but the application guard required the first character to be a letter or underscore. The guard now accepts digit-leading literal local IDs. It still rejects external references, paths and XPointer, and still requires a unique matching ID. No digest, canonicalization, RSA, invoice-coverage or XML security validation was disabled.

Local checks using the two supplied files confirmed:

- `6001824667-C26TAV100.xml`: seller and Tax Authority signatures pass integrity verification, including every signed reference.
- `SmartBill_TEST_XML_chu_ky_khong_khop.xml`: both signatures fail integrity verification.

These private files were read locally and were not copied into the repository. A synthetic digit-leading UUID regression covers both signatures, a changed payment total, duplicate IDs and unsafe references. Invalid signatures are no longer internally mislabelled as an unsigned invoice merely because verified coverage was unavailable.

The existing signature card is titled “Kiểm tra chữ ký số” and shows one concise status, such as “Dữ liệu khớp chữ ký số”. Coverage, certificate trust, revocation and server diagnostics remain in the result objects, but are omitted from the default UI. The XML preview also omits default certificate/revocation diagnostics. No layout, review flow or portal access behavior changed. Existing stored verification results refresh when the XML is uploaded/replaced; this change does not rewrite historical results.

The extension regression now checks an Ant Design notification with the exact text “Không tồn tại hóa đơn”, without requiring `role=alert`. Browser E2E verifies that this notification appears neutrally as “Không tồn tại hóa đơn trên Cổng thuế.”, without fraud/tampering claims, and does not alter the independently stored XML signature result. It also verifies the concise passing status after a signed XML replacement.

Follow-up validation: **64 server tests passed** (one integration test skipped there and passed separately against isolated PostgreSQL 17); **9 extension tests passed**; **full browser E2E passed**; **production build passed** with the existing chunk-size advisory. CAPTCHA remains manual, and trust/revocation remain unverified internally.

## XML preview signature placement

The invoice footer keeps its existing two-column layout. Local seller status and signer name now appear under “Người bán hàng”; local buyer status and signer name appear under “Người mua hàng” only if that signature exists. Generic signature cards and portal signature information have been removed from this preview. Portal results remain in the Tax Portal tab.

The upload preview now receives the already computed local signature metadata, and its existing summary shows that result immediately. Buyer placement (`NMua`) is labelled `buyer` in display metadata; cryptographic verification, security checks, reconciliation and portal logic are unchanged. Synthetic browser checks cover seller-only and seller/buyer uploads, immediate summary and preview results, signer placement, absent buyer signatures, lack of duplicate cards, and independence from portal results. Validation: 65 server tests passed (integration ran separately and passed), full browser E2E passed, production build passed with the existing chunk-size advisory.

## Compact signature stamps and portal workflow wording

The existing seller/buyer footer areas now use compact signature stamps with the established emerald palette, a light green background, thin border and prominent checkmark. A checkmark is shown only for that signer's valid cryptographic result covering invoice data. Other states show their concise warnings without a green checkmark. Signer names and optional signing dates are displayed within the same columns; dates are extracted only from authenticated reference bytes after signature verification. No original PDF/XML is rewritten, and no certificate-validity claim is added.

The existing reconciliation banner now carries the portal prompt “Vui lòng kiểm tra hóa đơn trên Cổng thuế.” even when documents match. It shows “Hóa đơn đáp ứng các điều kiện kiểm tra.” only after a current successful portal check and passing required data, signature and reconciliation checks. Current signature/portal failures and source mismatches prevent that success message. A purchase bill remains optional; if present, its existing reconciliation result must pass. Backend validation, review transitions, CAPTCHA handling and portal verification logic are unchanged; the workflow summary is presentation only.

Regression evidence: 74 server tests passed (one integration test skipped in the unit run and passed separately against PostgreSQL 17), full Chromium E2E passed, production build passed with the existing chunk-size advisory. Browser checks include verified seller/buyer stamp placement, signer/date display, absent buyer signatures, no checkmark for invalid/unsigned/unverified states, the portal prompt after matching documents, the conditions-met message after successful portal verification, and preservation of invoice-not-found warnings. The stamp was visually reviewed using a synthetic invoice screenshot.
