import { mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import Decimal from 'decimal.js';
import { config } from '../server/src/config/env.js';
import {
  extractWithGemini,
  verifyGeminiModel,
} from '../server/src/services/gemini-extraction.service.js';
import { createAiInvoiceFixtures } from '../server/test/fixtures/ai-invoices.js';
if (!process.argv.includes('--live'))
  throw new Error(
    'Use --live to authorize cloud benchmarking of generated synthetic fixtures only.',
  );
const out =
  process.argv.find((arg) => arg.startsWith('--output='))?.slice(9) ||
  '/tmp/smartbill-gemini-benchmark.json';
const modelArg = process.argv.find((arg) => arg.startsWith('--models='))?.slice(9);
const models = modelArg?.split(',') || ['gemini-4-hydrogen', 'gemini-3.8-flash'];
const fixtures = createAiInvoiceFixtures();
await mkdir('/tmp/smartbill-ai-fixtures', { recursive: true });
for (const fixture of fixtures)
  await writeFile(
    `/tmp/smartbill-ai-fixtures/${fixture.id}.${fixture.mime === 'application/pdf' ? 'pdf' : fixture.mime === 'image/jpeg' ? 'jpg' : 'png'}`,
    fixture.bytes,
  );
const numeric = new Set([
  'subtotal',
  'discountAmount',
  'taxAmount',
  'total',
  'quantity',
  'unitPrice',
  'amount',
]);
function score(expected, actual) {
  let matched = 0,
    total = 0;
  const mismatches = [];
  const compare = (path, key, a, b) => {
    total++;
    let equal;
    if (a === null) equal = b === null;
    else if (numeric.has(key)) {
      try {
        equal = new Decimal(a).eq(b);
      } catch {
        equal = false;
      }
    } else
      equal =
        String(a).normalize('NFC').replace(/\s+/g, ' ').trim() ===
        String(b ?? '')
          .normalize('NFC')
          .replace(/\s+/g, ' ')
          .trim();
    if (equal) matched++;
    else mismatches.push({ field: path, expected: a, actual: b ?? null });
  };
  for (const [key, value] of Object.entries(expected)) {
    if (key === 'items') {
      compare('items.length', 'count', value.length, actual.items?.length);
      value.forEach((item, i) => {
        for (const [field, v] of Object.entries(item))
          compare(`items.${i}.${field}`, field, v, actual.items?.[i]?.[field]);
      });
    } else compare(key, key, value, actual[key]);
  }
  return { matched, total, accuracy: matched / total, mismatches };
}
const report = { syntheticOnly: true, createdAt: new Date().toISOString(), models: [] };
const { createViettelKkkntPdfAndXml } =
  await import('../server/test/fixtures/pdf-fixture-builder.js');
const { extractDocument } = await import('../server/src/services/extract.service.js');
const baselinePath = '/tmp/smartbill-ai-fixtures/text-baseline.pdf';
await writeFile(baselinePath, createViettelKkkntPdfAndXml().pdf);
const baselineStart = performance.now();
const baseline = await extractDocument(baselinePath, 'application/pdf', {
  geminiFn: async () => {
    throw new Error('Text baseline must not invoke AI');
  },
});
report.pdfTextBaseline = {
  fixture: 'existing-synthetic-text-pdf',
  method: baseline.method,
  ...score(
    {
      sellerTaxCode: '0109990001',
      symbol: '1C26TMA',
      number: '28',
      date: '2026-08-06',
      total: '4248986000',
    },
    baseline.data,
  ),
  durationMs: Math.round(performance.now() - baselineStart),
  apiUsage: { generationRequests: 0, modelRequests: 0 },
};
for (const model of models) {
  const entry = { model, cases: [] };
  report.models.push(entry);
  const settings = { ...config.gemini, enabled: true, model, timeoutMs: 120000 };
  try {
    entry.availability = await verifyGeminiModel(settings);
  } catch (error) {
    entry.errorCode = error.code || 'AI_UNAVAILABLE';
    continue;
  }
  for (const fixture of fixtures) {
    const started = performance.now();
    try {
      const result = await extractWithGemini(fixture.bytes, fixture.mime, {
        authorized: true,
        settings,
      });
      entry.cases.push({
        fixture: fixture.id,
        ...score(fixture.expected, result.metadata.originalInvoice),
        durationMs: Math.round(performance.now() - started),
        usage: result.metadata.usage,
        apiUsage: result.metadata.apiUsage,
      });
    } catch (error) {
      entry.cases.push({
        fixture: fixture.id,
        errorCode: error.code || 'AI_UNAVAILABLE',
        durationMs: Math.round(performance.now() - started),
      });
    }
    await writeFile(out, JSON.stringify(report, null, 2));
  }
  const completed = entry.cases.filter((c) => !c.errorCode);
  entry.summary = {
    completed: completed.length,
    totalCases: fixtures.length,
    accuracy: completed.length
      ? completed.reduce((a, c) => a + c.matched, 0) / completed.reduce((a, c) => a + c.total, 0)
      : null,
    meanAttemptDurationMs: entry.cases.length
      ? Math.round(
          entry.cases.reduce((sum, entry) => sum + entry.durationMs, 0) / entry.cases.length,
        )
      : null,
    meanDurationMs: completed.length
      ? Math.round(completed.reduce((a, c) => a + c.durationMs, 0) / completed.length)
      : null,
    totalTokens: completed.length
      ? completed.reduce((a, c) => a + (c.usage.totalTokenCount || 0), 0)
      : null,
    generationRequests: entry.cases.length,
    modelRequests: entry.cases.length + 1,
  };
}
await writeFile(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
