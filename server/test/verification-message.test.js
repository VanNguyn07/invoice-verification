import test from 'node:test';
import assert from 'node:assert/strict';
import { invoiceVerificationMessage } from '../../client/src/utils/verification.js';
const prompt = 'Vui lòng kiểm tra hóa đơn trên Cổng thuế.';
const success = 'Hóa đơn đáp ứng các điều kiện kiểm tra.';
function invoice() {
  return {
    mime_type: 'application/pdf',
    data_version: 2,
    processing_state: 'ready',
    validation_state: 'passed',
    findings: [],
    xmlReference: {
      version: 3,
      xml_sha256: 'current',
      extras: {
        signatureVerification: {
          status: 'valid',
          integrity: 'valid',
          signatures: [{ role: 'seller', status: 'valid', coversInvoice: true }],
        },
      },
    },
    xmlReconciliation: {
      status: 'MATCHED',
      invoice_version: 2,
      xml_version: 3,
      fields: [],
      items: [],
    },
    checks: [
      {
        kind: 'xml_portal',
        method: 'extension_dom',
        invoice_version: 2,
        outcome: 'MATCH',
        result: {
          xmlVersion: 3,
          xmlSha256: 'current',
          portalReturned: { verifiedByPortalResponse: true },
          portalXmlReconciliation: { status: 'VERIFIED', fields: [] },
        },
      },
    ],
  };
}
test('matched PDF/XML with optional matched bill still requires a portal check', () => {
  for (const hasBill of [false, true]) {
    const i = invoice();
    i.checks = [];
    if (hasBill) {
      i.purchaseBill = {};
      i.billReconciliation = { status: 'MATCHED' };
    }
    assert.deepEqual(invoiceVerificationMessage(i), { status: 'pending', text: prompt });
  }
});
test('current successful portal and required checks yield conditions-met message with or without a bill', () => {
  for (const hasBill of [false, true]) {
    const i = invoice();
    if (hasBill) {
      i.purchaseBill = {};
      i.billReconciliation = { status: 'MATCHED', stale: false };
    }
    assert.equal(invoiceVerificationMessage(i).text, success);
  }
});
test('matching documents and a successful portal cannot override any failed or unavailable signature state', () => {
  for (const status of ['invalid', 'unsigned', 'unsupported', 'unverified']) {
    const i = invoice();
    i.purchaseBill = {};
    i.billReconciliation = { status: 'MATCHED' };
    i.xmlReference.extras.signatureVerification.status = status;
    assert.equal(invoiceVerificationMessage(i).status, 'warning');
    assert.notEqual(invoiceVerificationMessage(i).text, success);
    i.checks = [];
    assert.equal(invoiceVerificationMessage(i).prompt, prompt);
  }
  for (const mutate of [
    (s) => {
      s.signatures[0].status = 'invalid';
    },
    (s) => {
      s.signatures[0].coversInvoice = false;
    },
    (s) => {
      s.integrity = 'unverified';
    },
    (s) => {
      s.signatures = [];
    },
  ]) {
    const i = invoice();
    mutate(i.xmlReference.extras.signatureVerification);
    assert.equal(invoiceVerificationMessage(i).status, 'warning');
  }
});
test('portal failures stay warnings despite matching documents and valid signatures', () => {
  for (const outcome of [
    'NOT_FOUND',
    'MISMATCH',
    'CAPTCHA_REJECTED',
    'ERROR',
    'UNAVAILABLE',
    'UNRECOGNIZED_RESPONSE',
  ]) {
    const i = invoice();
    i.checks[0].outcome = outcome;
    const result = invoiceVerificationMessage(i);
    assert.equal(result.status, 'warning');
    assert.equal(result.prompt, prompt);
    if (outcome === 'NOT_FOUND') assert.equal(result.text, 'Không tồn tại hóa đơn trên Cổng thuế.');
  }
});
test('XML replacement or invoice edit invalidates previous portal success', () => {
  for (const mutate of [
    (i) => {
      i.xmlReference.version++;
    },
    (i) => {
      i.xmlReference.xml_sha256 = 'new';
    },
    (i) => {
      i.data_version++;
    },
  ]) {
    const i = invoice();
    mutate(i);
    assert.equal(invoiceVerificationMessage(i).text, prompt);
  }
});
test('incomplete, stale, or mismatched document checks and dirty edits cannot show success', () => {
  for (const mutate of [
    (i) => {
      i.xmlReconciliation.status = 'MISMATCHED';
    },
    (i) => {
      i.xmlReconciliation.xml_version = 1;
    },
    (i) => {
      i.xmlReconciliation.fields = [{ critical: true, status: 'missing' }];
    },
    (i) => {
      i.xmlReconciliation.items = [{ status: 'missing' }];
    },
    (i) => {
      i.validation_state = 'errors';
    },
    (i) => {
      i.processing_state = 'processing';
    },
    (i) => {
      i.findings = [{ severity: 'error' }];
    },
    (i) => {
      delete i.xmlReference;
    },
    (i) => {
      i.purchaseBill = {};
      i.billReconciliation = { status: 'AMOUNT_MISMATCH' };
    },
    (i) => {
      i.purchaseBill = {};
      i.billReconciliation = { status: 'MATCHED', stale: true };
    },
  ]) {
    const i = invoice();
    mutate(i);
    assert.notEqual(invoiceVerificationMessage(i).text, success);
  }
  assert.equal(invoiceVerificationMessage(invoice(), true).status, 'warning');
});
test('contradictory or incomplete portal results cannot show success', () => {
  for (const mutate of [
    (r) => {
      r.failure = { code: 'NOT_FOUND' };
    },
    (r) => {
      r.portalReturned.verifiedByPortalResponse = false;
    },
    (r) => {
      r.portalReturned.digitalSignatures = { seller: { statusValid: false } };
    },
    (r) => {
      r.portalXmlReconciliation.status = 'MISMATCHED';
    },
    (r) => {
      r.portalXmlReconciliation.fields = [{ critical: true, status: 'insufficient_data' }];
    },
  ]) {
    const i = invoice();
    mutate(i.checks[0].result);
    assert.equal(invoiceVerificationMessage(i).status, 'warning');
  }
});
test('current source failure is retained, while superseded failures do not override fresh success', () => {
  const i = invoice();
  i.checks.push({ kind: 'company', invoice_version: 2, outcome: 'NOT_FOUND' });
  assert.equal(invoiceVerificationMessage(i).status, 'warning');
  i.checks.unshift({ kind: 'company', invoice_version: 2, outcome: 'FOUND' });
  assert.equal(invoiceVerificationMessage(i).text, success);
});
