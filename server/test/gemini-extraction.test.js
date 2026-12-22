import { reconcileBillWithInvoice } from '../src/services/bill.service.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fields, validateInvoice } from '../src/services/invoice-data.service.js';
import { config } from '../src/config/env.js';
import {
  extractWithGemini,
  adaptGeminiInvoice,
  verifyGeminiModel,
  INVOICE_JSON_SCHEMA,
} from '../src/services/gemini-extraction.service.js';
import { extractDocument } from '../src/services/extract.service.js';
import { createAiInvoiceFixtures } from './fixtures/ai-invoices.js';
import { buildSyntheticPdf, createViettelKkkntPdfAndXml } from './fixtures/pdf-fixture-builder.js';
const fixtures = createAiInvoiceFixtures();
const settings = {
  enabled: true,
  apiKey: 'SYNTHETIC_TEST_SECRET',
  model: 'gemini-3.8-flash',
  timeoutMs: 1000,
  maxBytes: 10 * 1024 * 1024,
  maxOutputTokens: 8192,
};
const response = (invoice = fixtures[0].expected, uncertainFields = []) => ({
  candidates: [
    {
      finishReason: 'STOP',
      content: { parts: [{ text: JSON.stringify({ invoice, uncertainFields }) }] },
    },
  ],
  usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 250, totalTokenCount: 550 },
});
function mockFetch(body = response()) {
  const calls = [];
  return {
    calls,
    fetchFn: async (url, options) => {
      calls.push({ url, options });
      return new Response(
        JSON.stringify(
          url.endsWith(':generateContent')
            ? body
            : { supportedGenerationMethods: ['generateContent'], outputTokenLimit: 8192 },
        ),
        { status: 200 },
      );
    },
  };
}
test('structured output uses exact existing keys, strings/nulls and all line items; key stays in headers', async () => {
  const mock = mockFetch();
  const result = await extractWithGemini(fixtures[0].bytes, fixtures[0].mime, {
    authorized: true,
    settings,
    fetchFn: mock.fetchFn,
  });
  assert.equal(result.method, 'gemini');
  assert.equal(result.data.items.length, 3);
  assert.equal(result.data.total, '660000');
  assert.deepEqual(result.metadata.originalInvoice, fixtures[0].expected);
  assert.equal(result.metadata.originalInvoice.discountAmount, null);
  assert.equal(result.data.discountAmount, '');
  assert.deepEqual(INVOICE_JSON_SCHEMA.properties.invoice.required, [...fields, 'items']);
  const request = JSON.parse(mock.calls[1].options.body);
  assert.equal(request.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(request.generationConfig.responseJsonSchema, INVOICE_JSON_SCHEMA);
  assert.equal(request.contents[0].parts[0].inlineData.mimeType, 'image/png');
  assert.ok(!mock.calls[1].url.includes(settings.apiKey));
  assert.ok(!mock.calls[1].options.body.includes(settings.apiKey));
  assert.equal(result.metadata.usage.totalTokenCount, 550);
  assert.ok(result.metadata.durationMs >= 0);
});
test('authorization, configuration, input limits and model support fail before invoice transmission', async () => {
  const mock = mockFetch();
  await assert.rejects(
    extractWithGemini(fixtures[0].bytes, 'image/png', { settings, fetchFn: mock.fetchFn }),
    { code: 'AI_CONSENT_REQUIRED' },
  );
  assert.equal(mock.calls.length, 0);
  await assert.rejects(
    extractWithGemini(fixtures[0].bytes, 'image/png', {
      authorized: true,
      settings: { ...settings, enabled: false },
      fetchFn: mock.fetchFn,
    }),
    { code: 'AI_NOT_CONFIGURED' },
  );
  assert.equal(mock.calls.length, 0);
  await assert.rejects(
    extractWithGemini(fixtures[0].bytes, 'image/png', {
      authorized: true,
      settings: { ...settings, maxBytes: 1 },
      fetchFn: mock.fetchFn,
    }),
    { code: 'AI_FILE_LIMIT' },
  );
  assert.equal(mock.calls.length, 0);
  await assert.rejects(
    verifyGeminiModel(
      settings,
      async () => new Response(JSON.stringify({ supportedGenerationMethods: ['embedContent'] })),
    ),
    { code: 'AI_MODEL_UNAVAILABLE' },
  );
});
test('unreadable fields stay null in original data and blank in form; no currency or totals invented', () => {
  const invoice = { ...fixtures[0].expected, total: null, currency: null, number: null };
  const result = adaptGeminiInvoice({ invoice, uncertainFields: ['total', 'items.0.quantity'] });
  assert.equal(result.data.total, '');
  assert.equal(result.data.currency, '');
  assert.equal(result.data.number, '');
  assert.equal(result.metadata.originalInvoice.total, null);
  assert.ok(
    result.metadata.reviewFields.some(
      (f) => f.field === 'items.0.quantity' && f.code === 'AI_UNCERTAIN',
    ),
  );
});
test('malformed structured responses, truncation and safety refusal never populate fabricated data', async () => {
  for (const body of [
    { candidates: [{ finishReason: 'MAX_TOKENS' }] },
    { promptFeedback: { blockReason: 'SAFETY' } },
    response({ ...fixtures[0].expected, total: 660000 }),
    response({ ...fixtures[0].expected, extraneous: 'forbidden' }),
  ]) {
    const mock = mockFetch(body);
    await assert.rejects(
      extractWithGemini(fixtures[0].bytes, 'image/png', {
        authorized: true,
        settings,
        fetchFn: mock.fetchFn,
      }),
      (e) => ['AI_SCHEMA_INVALID', 'AI_INCOMPLETE_RESPONSE'].includes(e.code),
    );
  }
});
test('invalid numbers/dates are flagged, raw values preserved, and inconsistent arithmetic is not repaired', () => {
  const result = adaptGeminiInvoice({
    invoice: { ...fixtures[0].expected, date: '2026-99-20', subtotal: 'invalid', total: '660001' },
    uncertainFields: [],
  });
  assert.equal(result.data.date, '');
  assert.equal(result.data.subtotal, '');
  assert.equal(result.metadata.originalInvoice.subtotal, 'invalid');
  assert.equal(result.data.total, '660001');
  assert.ok(
    result.metadata.reviewFields.some((f) => f.field === 'date' && f.code === 'AI_FIELD_INVALID'),
  );
  const inconsistent = adaptGeminiInvoice({
    invoice: { ...fixtures[0].expected, total: '700000' },
    uncertainFields: [],
  });
  assert.ok(validateInvoice(inconsistent.data).findings.some((f) => f.code.includes('TOTAL')));
});
test('network/timeout/quota errors expose no provider bodies or secrets', async () => {
  for (const [fetchFn, code] of [
    [
      async () => new Response('private provider contents', { status: 503 }),
      'AI_PROVIDER_UNAVAILABLE',
    ],
    [
      async () => new Response('SENSITIVE_INVOICE ' + settings.apiKey, { status: 429 }),
      'AI_RATE_LIMIT',
    ],
    [
      async () => {
        throw new DOMException('private info', 'TimeoutError');
      },
      'AI_TIMEOUT',
    ],
    [
      async () => {
        throw new Error('SENSITIVE_INVOICE');
      },
      'AI_NETWORK_ERROR',
    ],
  ]) {
    await assert.rejects(
      extractWithGemini(fixtures[0].bytes, 'image/png', { authorized: true, settings, fetchFn }),
      (e) =>
        e.code === code && !e.message.includes('SENSITIVE') && !e.message.includes(settings.apiKey),
    );
  }
});
test('image and scanned PDF routes invoke Gemini directly without OCR; unconsented uploads cannot invoke it', async () => {
  const previous = config.gemini;
  config.gemini = { ...settings };
  await mkdir('/tmp/smartbill-ai-test', { recursive: true });
  try {
    for (const fixture of fixtures.slice(0, 3)) {
      const path = `/tmp/smartbill-ai-test/${fixture.id}`;
      await writeFile(path, fixture.bytes);
      let calls = 0;
      const result = await extractDocument(path, fixture.mime, {
        cloudAiAuthorized: true,
        geminiFn: async (bytes, mime, options) => {
          calls++;
          assert.deepEqual(bytes, fixture.bytes);
          assert.equal(mime, fixture.mime);
          assert.equal(options.authorized, true);
          return {
            ...adaptGeminiInvoice({ invoice: fixture.expected, uncertainFields: [] }),
            method: 'gemini',
            rawText: '',
          };
        },
        ocrFn: async () => {
          assert.fail('OCR must not run first');
        },
      });
      assert.equal(calls, 1);
      assert.equal(result.data.items.length, fixture.expected.items.length);
      await assert.rejects(
        extractDocument(path, fixture.mime, {
          geminiFn: async () => assert.fail('unauthorized AI call'),
          ocrFn: async () => assert.fail('unauthorized OCR fallback'),
        }),
        { code: 'AI_CONSENT_REQUIRED' },
      );
    }
  } finally {
    config.gemini = previous;
  }
});
test('complete text PDFs keep PDF.js; AI fallback only fills missing values and flags conflicts', async () => {
  const previous = config.gemini;
  config.gemini = { ...settings };
  try {
    const full = createViettelKkkntPdfAndXml();
    const fullPath = '/tmp/smartbill-ai-test/text.pdf';
    await writeFile(fullPath, full.pdf);
    const complete = await extractDocument(fullPath, 'application/pdf', {
      cloudAiAuthorized: true,
      geminiFn: async () => assert.fail('complete PDF must stay local'),
    });
    assert.equal(complete.method, 'pdf_text');
    const partial = buildSyntheticPdf({
      items: [
        { text: 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG', x: 40, y: 760 },
        { text: 'Đơn vị bán hàng: CÔNG TY VĂN BẢN MẪU', x: 40, y: 720 },
        { text: 'Mã số thuế: 0109990001', x: 40, y: 690 },
        { text: 'Ký hiệu: 1C26SYN Số: 00000123', x: 40, y: 650 },
        { text: 'Ngày 15 tháng 10 năm 2026', x: 40, y: 620 },
      ],
    });
    const path = '/tmp/smartbill-ai-test/partial.pdf';
    await writeFile(path, partial);
    const fallback = await extractDocument(path, 'application/pdf', {
      cloudAiAuthorized: true,
      geminiFn: async () => ({
        ...adaptGeminiInvoice({ invoice: fixtures[0].expected, uncertainFields: [] }),
        method: 'gemini',
        rawText: '',
      }),
      ocrFn: async () => assert.fail('OCR fallback must not run'),
    });
    assert.equal(fallback.method, 'pdf_text_gemini');
    assert.equal(
      reconcileBillWithInvoice({
        bill: {
          sellerName: fallback.data.sellerName,
          sellerTaxCode: fallback.data.sellerTaxCode,
          totalAmount: fallback.data.total,
        },
        invoiceData: fallback.data,
        extraction: fallback,
        mimeType: 'application/pdf',
        invoiceVersion: 1,
        processingState: 'ready',
      }).status,
      'MATCHED',
    );
    assert.equal(fallback.data.total, '660000');
    assert.equal(fallback.metadata.fieldSources.total, 'gemini');
    assert.equal(fallback.data.sellerName, fallback.metadata.pdfTextData.sellerName);
    assert.notEqual(fallback.data.sellerName, fixtures[0].expected.sellerName);
    assert.ok(
      fallback.metadata.reviewFields.some(
        (f) => f.field === 'sellerName' && f.code === 'AI_SOURCE_CONFLICT',
      ),
    );
    const failed = await extractDocument(path, 'application/pdf', {
      cloudAiAuthorized: true,
      geminiFn: async () => {
        throw new Error('provider failed');
      },
    });
    assert.equal(failed.method, 'pdf_text');
    assert.equal(failed.data.total, '');
    assert.ok(failed.metadata.aiFailure);
  } finally {
    config.gemini = previous;
  }
});
