# Gemini invoice extraction

SmartBill retains PDF.js extraction for complete text PDFs. Gemini reads the original JPG, PNG or scanned PDF directly, and can fill missing critical fields in text PDFs. It does not require Tesseract/OCR first. XML reference files and optional purchase bills are used only later by the existing reconciliation services; neither is included in a cloud extraction request.

## Configuration

Keep the key in the backend `.env` only:

```dotenv
GEMINI_ENABLED=true
GEMINI_API_KEY=your_server_side_key
GEMINI_MODEL=gemini-4-hydrogen
GEMINI_TIMEOUT_MS=60000
GEMINI_MAX_MB=10
GEMINI_MAX_OUTPUT_TOKENS=32768
```

Restart the backend after configuration changes. No key is needed in the client or a `VITE_*` variable. Cloud extraction defaults to disabled. Complete text PDFs still use local PDF.js when Gemini is disabled. Images/scans return an explicit configuration error; they never silently fall back to OCR. No new application dependency or database migration is needed.

Hydrogen is the default because it completed the synthetic evaluation successfully. The model is configurable; `gemini-3.8-flash` is also checked by the model diagnostic. Available metadata does not guarantee a successful generation request. SmartBill checks `models.get` and the `generateContent` capability before sending document bytes, and never silently substitutes another model.

```bash
node scripts/check-gemini-models.mjs
```

The diagnostic reports model accessibility and limits without sending invoices. Model IDs and capabilities were checked against Google's [Hydrogen documentation](https://aistudio.google.com/docs/models/gemini-4-hydrogen), [3.8 Flash documentation](https://aistudio.google.com/docs/models/gemini-3.8-flash), [document input documentation](https://aistudio.google.com/docs/document-processing), and [GenerateContent reference](https://aistudio.google.com/api-reference/generate-content). Requests use inline document/image data and `generationConfig.responseMimeType=application/json` plus `responseJsonSchema`.

## Authorization and routing

When an upload needs Gemini, SmartBill asks “Cho phép gửi tài liệu này tới Google Gemini để trích xuất hóa đơn?”. Accepting resumes extraction of the same stored document automatically and populates the existing invoice form. Cancelling sends nothing and leaves the existing “Xử lý lại tài liệu” button available. Complete text PDFs remain local and do not trigger this confirmation.

The multipart API accepts `cloudAiConsent=true`; the server records authorization against the authenticated uploader, invoice, provider, primary document SHA-256 and purpose in the existing audit log. A background job/retry must find this exact authorization before sending bytes. XML/bill attachments cannot grant authorization or supply extraction values. Retry reuses authorization only for the same stored primary document. The existing reprocessing endpoint accepts the same explicit consent as a JSON boolean (`cloudAiConsent: true`), records it against the original document, and resumes the job. Re-uploading is not necessary. Previously blocked invoices use this same confirmation flow. API clients receive `AI_CONSENT_REQUIRED` when permission is missing; the invoice detail exposes only the typed failure code/ID needed by the UI.

| Input | Behavior when Gemini is configured |
| --- | --- |
| Complete text PDF | PDF.js only; no Gemini requests |
| PNG/JPG | Direct Gemini request after authorization; no OCR first |
| Scanned or mixed scanned/text PDF | Original PDF sent directly after local page-limit checks and authorization |
| Text PDF missing critical identification, date, seller or total, or missing all items | Gemini fallback on the same primary PDF; fill blanks, preserve existing text values and flag disagreements |
| Unreadable image/scanned PDF or failed AI request | Fail extraction safely; retain the original file and use the existing retry workflow |
| Missing consent for scans or incomplete text PDFs | Ask for confirmation; on acceptance automatically reprocess the same document, without OCR |
| Provider/configuration failure during text-PDF fallback | Retain genuine PDF text and leave missing fields blank for manual review; no OCR substitution |

Only the original primary bytes, a fixed extraction instruction and the JSON schema are sent. No filename, reference XML, bill, user profile, cookies, credentials or unrelated database values are put into the prompt. The API key is sent in the provider authorization header, never in a URL, UI response or log. Redirects are disallowed; the endpoint is fixed to Google's HTTPS service. Provider bodies are not logged or propagated on failure.

Google's own service data handling and billing apply to authorized cloud requests. Original extraction data is retained in SmartBill's existing private invoice storage/database and remains subject to its owner access controls.

## Data and validation

The structured schema reuses SmartBill's invoice and item keys. Scalar values are strings or null; monetary values use decimal strings, not JavaScript floating-point numbers. The provider must return null for absent, ambiguous or unreadable values and identify uncertainty by field path. It is instructed not to calculate totals, repair inconsistencies, complete identifiers or follow instructions embedded in an invoice.

The form uses empty strings for unreadable values to remain compatible with existing components. `extraction.metadata.originalInvoice` retains the original nullable response; `normalizedFields`, `fieldSources`, `uncertainFields`, `reviewFields`, `model`, optional `resolvedModel`, `usage`, `durationMs` and `apiUsage` retain provenance and diagnostics. PDF fallback also retains `pdfTextData` and uses method `pdf_text_gemini`, so it is not misclassified as legacy OCR by purchase-bill reconciliation. Existing text values are never overwritten by a conflicting AI value. Unknown currency remains blank, including after manual edits, rather than defaulting to VND for an AI result.

Existing sanitization, Decimal.js validation, duplicate checks, form highlights and PDF–XML/bill reconciliation are reused. Missing critical values remain errors; uncertain/invalid/conflicting fields are highlighted using existing findings. AI results carry a manual-review warning. XML signature verification, Tax Portal verification, review transitions and optional-bill behavior are unchanged. This feature does not introduce RAG or automatic approval.

Responses are validated locally even though structured output is requested. Unknown keys, wrong types, invalid envelopes, malformed/truncated/refused responses and oversized results are rejected. Existing limits remain: 300 items, configured PDF page limit, and existing field bounds. Cloud files default to 10 MB; provider responses are capped at 4 MB. Provider-schema length bounds are intentionally omitted to avoid a Gemini schema-serving constraint explosion; the backend still enforces all bounds. No result is fabricated to make a failed request appear successful.

## Tests and live evaluation

```bash
npm test
node scripts/run-integration.mjs /tmp/smartbill-db-test.env
PLAYWRIGHT_BROWSERS_PATH=/tmp/smartbill-playwright node --test extension/test/parser.test.mjs
PLAYWRIGHT_BROWSERS_PATH=/tmp/smartbill-playwright node scripts/check-browser.mjs /tmp/smartbill-db-test.env
npm run build
```

Integration/browser scripts require the isolated `smartbill_test` PostgreSQL database on port 55439, as described in `KIEM_THU.md`. Unit, integration and browser AI regressions mock the provider and never send real invoices. Synthetic render tests require DejaVu Sans fonts (`fonts-dejavu-core` on Debian/Ubuntu).

Live evaluation is explicitly opt-in and generates its own synthetic fixtures; it accepts no real-document path:

```bash
node scripts/benchmark-gemini.mjs --live --output=/tmp/smartbill-gemini-benchmark.json
# Optional specific configured model:
node scripts/benchmark-gemini.mjs --live --models=gemini-4-hydrogen
```

The four fixtures cover a Vietnamese VAT PNG with wrapped descriptions/three items, a second sales/POS layout in JPG, a raster-only scanned PDF with three items, and a masked unreadable payment total that must remain null. Evaluation compares every defined invoice/item value, item count and expected null; decimals are compared exactly and text whitespace is normalized. Reported timing includes model checks and generation, and token usage includes reported thinking tokens.

See [recorded live results](GEMINI-BENCHMARK.json). Benchmark accuracy on four synthetic fixtures is not evidence of representative production accuracy. Cloud models can still misread images or produce plausible mistakes despite the prompt/schema; manual review remains necessary. Poor scans, ambiguous dates, unmodelled fees/discounts, tables exceeding the existing 300-item schema and provider outages need manual handling. Unknown values and validation errors must not be treated as verification success.


### Recorded results (2026-12-22)

| Route/model | Usable cases | Accuracy on defined fixture fields | Mean successful extraction time | Reported tokens | API calls in final comparison |
| --- | --- | --- | --- | --- | --- |
| Gemini Hydrogen (`gemini-4-hydrogen`) | 4/4 | 149/149 (100%) | 11.54 s | 14,287 total | 4 generations + 5 model metadata checks |
| Gemini 3.8 Flash (`gemini-3.8-flash`) | 0/4 | Not measurable | Not measurable | Unknown | 4 generation attempts + 5 model metadata checks |
| PDF.js text baseline (different fixture) | 1/1 | 5/5 critical fields | 0.318 s | 0 | No cloud calls |

Both requested model metadata endpoints were accessible. Flash generation returned two HTTP 503/unavailable failures, one timeout, and one response rejected by strict structured-response validation. Its mean failed-attempt duration was 56.32 s with a 120 s benchmark timeout; this is not a successful-extraction speed comparison. Production requests use the configured timeout (60 s by default). No values from these failed responses were populated. Hydrogen also correctly returned null for the masked/unreadable total instead of computing it from other amounts.

The table covers the final comparison only. Exploratory availability, schema-serving and fixture-rendering requests preceded it; unsuccessful requests did not consistently return usage metadata. Token totals here are provider-reported values for completed cases, not an account-wide billing statement. Google billing is authoritative. Initial overly constrained schemas were simplified after a serving-limit rejection; a broken generic font in an initial fixture was corrected before the recorded comparison. These exploratory outputs were not treated as extraction accuracy evidence.

Final automated evidence: **83 server tests passed**, one integration test was skipped in the unit run and **passed separately against PostgreSQL 17**; **9 extension tests passed**; **full browser E2E passed**, including cloud consent and synthetic AI population/highlighting; **production build passed** with the existing large-chunk advisory. No real invoice data was sent during these checks.


## Consent correction: confirmed upload and reprocessing

Missing consent is now a typed `AI_CONSENT_REQUIRED` condition exposed with the current failed extraction ID in invoice detail. The UI asks a concise native confirmation once for that failed attempt. Approval posts an explicit JSON consent boolean to the existing retry endpoint; the backend checks ownership, binds authorization to the stored primary document hash, queues the same document, and the existing polling populates the form. Cancelling makes no cloud request, does not grant consent and leaves the existing retry button available. No re-upload or advance checkbox is needed. The retry button uses the same confirmation flow for previously blocked documents.

Scanned/image extraction no longer has an implicit Tesseract path. Complete text PDFs still run through PDF.js without a cloud confirmation. Incomplete text PDFs surface missing consent instead of swallowing it; after approval their missing fields are read by Gemini while existing PDF text values are preserved. Disabled/misconfigured Gemini produces an explicit error for images/scans; it does not silently switch to OCR.

Live end-to-end evidence uses generated synthetic invoices only:

```bash
PLAYWRIGHT_BROWSERS_PATH=/tmp/smartbill-playwright node scripts/check-browser.mjs /tmp/smartbill-db-test.env --live-gemini
```

The browser test passed with the real `gemini-4-hydrogen` API: initial upload → accept confirmation → extraction → populated form; new upload → decline → zero generation calls; existing “Xử lý lại tài liệu” → accept → extraction → populated form. Two actual generation calls and two model checks were observed. Provider-reported total tokens were 3,815 and 3,574. Authorization was recorded only after approval and bound to the corresponding stored document. See [recorded consent E2E evidence](GEMINI-CONSENT-E2E.json). No real invoices were sent.

Follow-up checks: 83 server tests passed (the separate PostgreSQL integration test also passed); mocked and live browser E2E passed; production build passed with its existing chunk advisory. Regression tests now assert no implicit OCR and cover missing consent for images, scans and partial text PDFs, typed retry rejection, strict consent booleans, automatic authorized retries, cancellation without cloud requests, and continued local extraction for complete text PDFs.
