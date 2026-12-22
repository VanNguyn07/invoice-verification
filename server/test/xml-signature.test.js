import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyXmlSignatures } from '../src/services/xml-signature.service.js';
import { extractXML } from '../src/services/extract.service.js';
import {
  reconcilePdfWithXml,
  reconcileXmlWithPortal,
} from '../src/services/xml-reconciliation.service.js';
import { unsignedXml, signXml } from './fixtures/signed-xml.js';

test('valid seller and Tax Authority signatures cover actual invoice while trust and revocation remain independent', () => {
  const result = verifyXmlSignatures(signXml(signXml(), 'CQT'));
  assert.equal(result.status, 'valid');
  assert.deepEqual(
    result.signatures.map((s) => s.role),
    ['seller', 'tax_authority'],
  );
  assert.ok(result.signatures.every((s) => s.coversInvoice));
  assert.equal(result.certificateTrust, 'unverified');
  assert.equal(result.revocation, 'unverified');
});
test('unchanged signatures reject a modified payment total; extraction verifies automatically', () => {
  const signed = signXml();
  assert.equal(extractXML(signed).metadata.xmlExtras.signatureVerification.status, 'valid');
  assert.equal(
    extractXML(signed.replace('100000', '100001')).metadata.signatureVerification.status,
    'invalid',
  );
});
test('unsigned, unsupported, and missing certificate states stay distinct', () => {
  assert.equal(verifyXmlSignatures(unsignedXml).status, 'unsigned');
  assert.equal(
    verifyXmlSignatures(signXml().replace('rsa-sha256', 'rsa-unknown')).status,
    'unsupported',
  );
  assert.equal(
    verifyXmlSignatures(signXml().replace(/<X509Certificate>.*?<\/X509Certificate>/s, '')).status,
    'unverified',
  );
});
test('reject duplicate IDs, invoice wrapping, unsafe references and XXE', () => {
  const signed = signXml();
  for (const xml of [
    signed.replace('<TTChung>', '<TTChung Id="invoice">'),
    signed.replace('</HDon>', '<DLHDon Id="decoy"/></HDon>'),
    signed.replace('URI="#invoice"', 'URI="https://example.invalid/data"'),
    '<!DOCTYPE HDon [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + signed,
  ]) {
    assert.equal(verifyXmlSignatures(xml).status, 'invalid');
  }
});
test('a valid signature over other data does not authenticate the invoice', () => {
  const xml = unsignedXml.replace('<DSCKS>', '<Other Id="other">test</Other><DSCKS>');
  assert.equal(
    verifyXmlSignatures(signXml(xml, 'NBan', "//*[local-name()='Other']")).status,
    'invalid',
  );
});
test('final totals use decimal equality including exactly one VND and large amounts', () => {
  const xml = extractXML(unsignedXml);
  for (const total of ['100001', '99999', '100000.01']) {
    const result = reconcilePdfWithXml({ pdfData: { ...xml.data, total }, xmlData: xml.data });
    assert.equal(result.status, 'MISMATCHED');
    assert.equal(result.fields.find((f) => f.key === 'total').status, 'mismatched');
  }
  const result = reconcilePdfWithXml({
    pdfData: { ...xml.data, total: '9007199254740993' },
    xmlData: { ...xml.data, total: '9007199254740992' },
  });
  assert.equal(result.status, 'MISMATCHED');
  assert.equal(
    reconcileXmlWithPortal({
      xmlData: { total: '100000' },
      portalReturned: { totalAmountText: '100.001' },
    }).status,
    'MISMATCHED',
  );
});

test('every signed reference is verified, including data outside the invoice', () => {
  const xml = unsignedXml.replace('<DSCKS>', '<Other Id="other">original</Other><DSCKS>');
  const signed = signXml(xml, 'NBan', ["//*[local-name()='DLHDon']", "//*[local-name()='Other']"]);
  assert.equal(verifyXmlSignatures(signed).status, 'valid');
  assert.equal(verifyXmlSignatures(signed.replace('original', 'changed')).status, 'invalid');
  const signatureChanged = signed.replace(/(<SignatureValue>)[A-Za-z0-9+\/]/, '$1!');
  assert.equal(verifyXmlSignatures(signatureChanged).status, 'invalid');
});

test('Viettel digit-leading local UUID references verify both signatures and reject changed totals', () => {
  const invoiceId = '2918dc62-0279-4acc-9f19-1886202a2bf5';
  const xml = unsignedXml.replace('Id="invoice"', `Id="${invoiceId}"`);
  const signed = signXml(signXml(xml), 'CQT');
  const result = verifyXmlSignatures(signed);
  assert.equal(result.status, 'valid');
  assert.deepEqual(
    result.signatures.map((s) => s.status),
    ['valid', 'valid'],
  );
  assert.ok(result.signatures.every((s) => s.coversInvoice));
  assert.equal(result.certificateTrust, 'unverified');
  assert.equal(result.revocation, 'unverified');
  const tampered = verifyXmlSignatures(signed.replace('100000', '100001'));
  assert.equal(tampered.status, 'invalid');
  assert.deepEqual(
    tampered.signatures.map((s) => s.status),
    ['invalid', 'invalid'],
  );
  assert.notEqual(tampered.reason, 'INVOICE_NOT_SIGNED');
  assert.equal(
    verifyXmlSignatures(signed.replace(`URI="#${invoiceId}"`, 'URI="#xpointer(/)"')).status,
    'invalid',
  );
  assert.equal(
    verifyXmlSignatures(signed.replace(`URI="#${invoiceId}"`, 'URI="https://example.invalid/"'))
      .status,
    'invalid',
  );
  assert.equal(
    verifyXmlSignatures(signed.replace('<TTChung>', `<TTChung Id="${invoiceId}">`)).status,
    'invalid',
  );
});

test('buyer placement is retained as display metadata without changing signature checks', () => {
  const buyerSigned = signXml(unsignedXml, 'CQT')
    .replace('<CQT>', '<NMua>')
    .replace('</CQT>', '</NMua>');
  const signed = signXml(buyerSigned);
  const result = verifyXmlSignatures(signed);
  assert.equal(result.status, 'valid');
  assert.deepEqual(
    result.signatures.map((s) => s.role),
    ['seller', 'buyer'],
  );
  assert.ok(result.signatures.every((s) => s.status === 'valid' && s.subject && s.coversInvoice));
  assert.equal(verifyXmlSignatures(signed.replace('100000', '100001')).status, 'invalid');
});

test('signing date is optional display metadata obtained only from verified references', () => {
  const xml = unsignedXml.replace(
    '<DSCKS>',
    '<SigningTime Id="when">2026-11-25T16:21:10</SigningTime><DSCKS>',
  );
  const signed = signXml(xml, 'NBan', [
    "//*[local-name()='DLHDon']",
    "//*[local-name()='SigningTime']",
  ]);
  const result = verifyXmlSignatures(signed);
  assert.equal(result.status, 'valid');
  assert.equal(result.signatures[0].signingTime, '2026-11-25T16:21:10');
  assert.equal(verifyXmlSignatures(signXml(xml)).signatures[0].signingTime, undefined);
  const modified = verifyXmlSignatures(
    signed.replace('2026-11-25T16:21:10', '2026-11-26T16:21:10'),
  );
  assert.equal(modified.status, 'invalid');
  assert.equal(modified.signatures[0].signingTime, undefined);
});
