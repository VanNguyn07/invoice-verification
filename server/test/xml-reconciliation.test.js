import test from 'node:test';
import assert from 'node:assert/strict';
import { extractXML } from '../src/services/extract.service.js';
import {
  extractPdfSupplementaryFields,
  reconcilePdfWithXml,
  reconcileXmlWithPortal,
} from '../src/services/xml-reconciliation.service.js';
import { reviewPolicy } from '../src/services/invoice-data.service.js';

const vatXml = `<HDon><DLHDon>
  <TTChung>
    <THDon>HÓA ĐƠN GIÁ TRỊ GIA TĂNG</THDon>
    <KHMSHDon>1</KHMSHDon>
    <KHHDon>C26THH</KHHDon>
    <SHDon>00000028</SHDon>
    <NLap>2026-08-06</NLap>
    <DVTTe>VND</DVTTe>
    <HTTToan>TM/CK</HTTToan>
  </TTChung>
  <NDHDon>
    <NBan><MST>6001621201</MST><Ten>Công ty Cà Phê Mẫu</Ten><DChi>Đắk Lắk</DChi></NBan>
    <NMua><MST>6001396732</MST><Ten>Công ty Mua Mẫu</Ten><DChi>TP HCM</DChi></NMua>
    <DSHHDVu>
      <HHDVu><THHDVu>Cà phê nhân xô</THHDVu><DVTinh>kg</DVTinh><SLuong>100</SLuong><DGia>98000</DGia><ThTien>9800000</ThTien><TSuat>5%</TSuat><TThue>490000</TThue></HHDVu>
    </DSHHDVu>
    <TToan><TgTCThue>9800000</TgTCThue><TgTThue>490000</TgTThue><TgTTTBSo>10290000</TgTTTBSo></TToan>
  </NDHDon>
</DLHDon><DSCKS><NBan><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"/></NBan></DSCKS></HDon>`;

const posXml = `<HDon><DLHDon>
  <TTChung>
    <THDon>HÓA ĐƠN BÁN HÀNG</THDon>
    <KHMSHDon>2</KHMSHDon>
    <KHHDon>C26MYY</KHHDon>
    <SHDon>00004570</SHDon>
    <NLap>2026-10-15</NLap>
    <DVTTe>VND</DVTTe>
  </TTChung>
  <NDHDon>
    <NBan><MST>068096003702</MST><Ten>Hộ Kinh Doanh Mẫu</Ten></NBan>
    <NMua><Ten>Khách lẻ</Ten></NMua>
    <DSHHDVu>
      <HHDVu><THHDVu>Dịch vụ ăn uống</THHDVu><SLuong>1</SLuong><DGia>216144</DGia><ThTien>216144</ThTien></HHDVu>
    </DSHHDVu>
    <TToan><TgTTTBSo>216144</TgTTTBSo></TToan>
  </NDHDon>
</DLHDon><MCCQT>M2-26-ABCD1234</MCCQT><DSCKS><NBan></NBan></DSCKS></HDon>`;

test('extractXML extracts xmlExtras including formNumber, MCCQT and hasSignatureNode', () => {
  const vat = extractXML(vatXml);
  assert.equal(vat.metadata.xmlExtras.formNumber, '1');
  assert.equal(vat.metadata.xmlExtras.invoiceTitle, 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG');
  assert.equal(vat.metadata.xmlExtras.hasSignatureNode, true);

  const pos = extractXML(posXml);
  assert.equal(pos.metadata.xmlExtras.formNumber, '2');
  assert.equal(pos.metadata.xmlExtras.taxAuthorityCode, 'M2-26-ABCD1234');
  assert.equal(pos.metadata.xmlExtras.hasSignatureNode, false);
});

test('reconcilePdfWithXml matches Circular 78 symbol prefix and normalized numbers', () => {
  const xml = extractXML(vatXml);
  const pdfData = {
    sellerTaxCode: '6001621201',
    sellerName: 'Công ty Cà Phê Mẫu',
    sellerAddress: 'Đắk Lắk',
    buyerTaxCode: '6001396732',
    buyerName: 'Công ty Mua Mẫu',
    buyerAddress: 'TP HCM',
    symbol: '1C26THH',
    number: '28',
    date: '2026-08-06',
    paymentMethod: 'TM/CK',
    currency: 'VND',
    subtotal: '9800000',
    taxRate: '5',
    taxAmount: '490000',
    total: '10290000',
    items: [
      {
        position: 1,
        description: 'Cà phê nhân xô',
        unit: 'kg',
        quantity: '100',
        unitPrice: '98000',
        amount: '9800000',
        taxRate: '5',
        taxAmount: '490000',
      },
    ],
  };

  const rec = reconcilePdfWithXml({
    pdfData,
    rawText: 'Ký hiệu: 1C26THH Số: 28',
    xmlData: xml.data,
    xmlExtras: xml.metadata.xmlExtras,
  });

  assert.equal(rec.status, 'MATCHED');
  assert.equal(rec.summary.mismatched, 0);
  assert.equal(rec.fields.find((f) => f.key === 'symbol').status, 'matched');
  assert.equal(rec.fields.find((f) => f.key === 'number').status, 'matched');
  assert.equal(rec.fields.find((f) => f.key === 'total').status, 'matched');
  assert.equal(rec.fields.find((f) => f.key === 'discountAmount').status, 'not_applicable');
  assert.equal(rec.items[0].status, 'matched');
});

test('reconcilePdfWithXml flags MISMATCHED on symbol form prefix or total discrepancy', () => {
  const xml = extractXML(vatXml);
  const rec = reconcilePdfWithXml({
    pdfData: {
      sellerTaxCode: '6001621201',
      sellerName: 'Công ty Cà Phê Mẫu',
      sellerAddress: 'Đắk Lắk',
      buyerTaxCode: '6001396732',
      buyerName: 'Công ty Mua Mẫu',
      buyerAddress: 'TP HCM',
      symbol: '2C26THH',
      number: '28',
      date: '2026-08-06',
      paymentMethod: 'TM/CK',
      currency: 'VND',
      subtotal: '9800000',
      taxRate: '5',
      taxAmount: '490000',
      total: '10290500',
      items: [],
    },
    rawText: '',
    xmlData: xml.data,
    xmlExtras: xml.metadata.xmlExtras,
  });

  assert.equal(rec.status, 'MISMATCHED');
  assert.equal(rec.fields.find((f) => f.key === 'symbol').status, 'mismatched');
  assert.equal(rec.fields.find((f) => f.key === 'total').status, 'mismatched');
});

test('reconcilePdfWithXml classifies INSUFFICIENT_DATA vs PENDING vs unreadable', () => {
  const xml = extractXML(posXml);
  const pending = reconcilePdfWithXml({
    pdfData: null,
    xmlData: xml.data,
    xmlExtras: xml.metadata.xmlExtras,
  });
  assert.equal(pending.status, 'PENDING');

  const insufficient = reconcilePdfWithXml({
    pdfData: {
      sellerTaxCode: '068096003702',
      sellerName: 'Hộ Kinh Doanh Mẫu',
      sellerAddress: '',
      buyerTaxCode: '',
      buyerName: '',
      buyerAddress: '',
      symbol: '2C26MYY',
      number: '',
      date: '2026-10-15',
      paymentMethod: '',
      currency: 'VND',
      subtotal: '',
      taxRate: '',
      taxAmount: '',
      total: '216144',
      items: [],
    },
    rawText: '',
    xmlData: xml.data,
    xmlExtras: xml.metadata.xmlExtras,
  });
  assert.equal(insufficient.status, 'INSUFFICIENT_DATA');
  assert.equal(insufficient.fields.find((f) => f.key === 'taxAuthorityCode').status, 'unreadable');
  assert.equal(insufficient.fields.find((f) => f.key === 'number').status, 'missing');
});

test('extractPdfSupplementaryFields extracts optional MCCQT and form number', () => {
  const sup = extractPdfSupplementaryFields(
    'Mẫu số: 1\nKý hiệu: C26THH\nMã của cơ quan thuế: 00A92F8C1234',
    { symbol: 'C26THH' },
  );
  assert.equal(sup.formNumber, '1');
  assert.equal(sup.taxAuthorityCode, '00A92F8C1234');
});

test('reviewPolicy enforces XML reconciliation gates and keeps extension_dom distinct from authenticated checks', () => {
  const inv = { processing_state: 'ready', review_state: 'draft', data_version: 1 };
  assert.throws(
    () => reviewPolicy(inv, [], [], 'submit', '', { status: 'MISMATCHED' }),
    (e) => e.code === 'XML_RECONCILIATION_MISMATCH',
  );
  assert.equal(reviewPolicy(inv, [], [], 'submit', '', { status: 'INSUFFICIENT_DATA' }), 'pending');

  const pendingInv = { processing_state: 'ready', review_state: 'pending', data_version: 1 };
  assert.throws(
    () =>
      reviewPolicy(
        pendingInv,
        [],
        [
          { invoice_version: 1, kind: 'company', method: 'extension_dom', outcome: 'FOUND' },
          { invoice_version: 1, kind: 'xml_portal', method: 'extension_dom', outcome: 'MATCH' },
        ],
        'accept',
        '',
        { status: 'MATCHED' },
      ),
    (e) => e.code === 'REASON_REQUIRED',
  );

  assert.throws(
    () =>
      reviewPolicy(
        pendingInv,
        [],
        [{ invoice_version: 1, kind: 'xml_portal', method: 'extension_dom', outcome: 'MISMATCH' }],
        'accept',
        'Lý do hợp lệ ít nhất 10 ký tự',
        { status: 'MATCHED' },
      ),
    (e) => e.code === 'SOURCE_MISMATCH',
  );
});

test('reconcilePdfWithXml never backfills missing PDF fields from XML and matches zero-discount POS invoices', () => {
  const xml = extractXML(posXml);
  const pdfData = {
    invoiceType: 'pos_sales',
    sellerTaxCode: '068096003702',
    sellerName: 'Hộ Kinh Doanh Mẫu',
    sellerAddress: '',
    buyerTaxCode: '',
    buyerName: '',
    buyerAddress: '',
    symbol: '2C26MYY',
    number: '',
    date: '2026-10-15',
    paymentMethod: '',
    currency: 'VND',
    subtotal: '',
    discountAmount: '',
    taxRate: '',
    taxAmount: '',
    total: '216144',
    items: [
      {
        position: 1,
        description: 'Dịch vụ ăn uống',
        unit: '',
        quantity: '1',
        unitPrice: '216144',
        amount: '216144',
        taxRate: '',
        taxAmount: '',
      },
    ],
  };

  const rec = reconcilePdfWithXml({
    pdfData,
    rawText: 'HÓA ĐƠN BÁN HÀNG\nMã CQT: M2-26-ABCD1234',
    xmlData: xml.data,
    xmlExtras: xml.metadata.xmlExtras,
  });

  // PDF data remains untouched (missing invoice number is NOT filled from XML)
  assert.equal(pdfData.number, '');
  assert.equal(rec.status, 'INSUFFICIENT_DATA');
  assert.equal(rec.fields.find((f) => f.key === 'number').status, 'missing');
  assert.equal(rec.fields.find((f) => f.key === 'number').pdfValue, '');
  assert.equal(rec.fields.find((f) => f.key === 'number').xmlValue, '00004570');
  assert.equal(rec.fields.find((f) => f.key === 'taxAuthorityCode').status, 'matched');
});

test('reconcilePdfWithXml flags missing applicable item columns and ignores benign KKKNT zero taxAmount', () => {
  const kkkntXml = vatXml
    .replace(
      '<TSuat>5%</TSuat><TThue>490000</TThue>',
      '<TSuat>KKKNT</TSuat><TThue>0.000000</TThue>',
    )
    .replace('<TgTThue>490000</TgTThue>', '<TgTThue>0</TgTThue>')
    .replace('<TgTTTBSo>10290000</TgTTTBSo>', '<TgTTTBSo>9800000</TgTTTBSo>');
  const xml = extractXML(kkkntXml);
  const pdfBase = {
    invoiceType: 'vat',
    sellerTaxCode: '6001621201',
    sellerName: 'Công ty Cà Phê Mẫu',
    sellerAddress: 'Đắk Lắk',
    buyerTaxCode: '6001396732',
    buyerName: 'Công ty Mua Mẫu',
    buyerAddress: 'TP HCM',
    symbol: '1C26THH',
    number: '28',
    date: '2026-08-06',
    paymentMethod: 'TM/CK',
    currency: 'VND',
    subtotal: '9800000',
    discountAmount: '',
    taxRate: 'KKKNT',
    taxAmount: '0',
    total: '9800000',
    items: [
      {
        position: 1,
        description: 'Cà phê nhân xô',
        unit: 'kg',
        quantity: '100',
        unitPrice: '98000',
        amount: '9800000',
        taxRate: 'KKKNT',
        taxAmount: '',
      },
    ],
  };
  const cleanRec = reconcilePdfWithXml({
    pdfData: pdfBase,
    rawText: 'Mẫu số: 1',
    xmlData: xml.data,
    xmlExtras: xml.metadata.xmlExtras,
  });
  assert.equal(cleanRec.status, 'MATCHED');
  assert.equal(cleanRec.items[0].status, 'matched');
  assert.equal(cleanRec.summary.unresolvedApplicable, 0);

  const missingUnitPdf = {
    ...pdfBase,
    items: [{ ...pdfBase.items[0], unit: '', quantity: '' }],
  };
  const incompleteRec = reconcilePdfWithXml({
    pdfData: missingUnitPdf,
    rawText: 'Mẫu số: 1',
    xmlData: xml.data,
    xmlExtras: xml.metadata.xmlExtras,
  });
  assert.equal(incompleteRec.items[0].status, 'missing');
  assert.ok(incompleteRec.summary.unresolvedApplicable >= 1);
});

test('reconcileXmlWithPortal handles truncated addresses, company abbreviations, displayed totals, and true mismatches', () => {
  const xml = extractXML(vatXml);
  const res = reconcileXmlWithPortal({
    xmlData: {
      ...xml.data,
      sellerName: 'Công ty TNHH Xuất nhập khẩu Thương mại & Dịch vụ Mẫu',
      sellerAddress: 'Buôn Kao, Phường Ea Kao, Tỉnh Đắk Lắk, Việt Nam',
      buyerAddress: 'Số 24 Hùng Vương, Quận 1, TP HCM',
    },
    xmlSupplied: {
      totalAmountText: '10.290.000',
      invoiceSymbol: 'C26THH',
      invoiceNumber: '00000028',
      sellerTaxCode: '6001621201',
    },
    portalReturned: {
      verifiedByPortalResponse: true,
      totalAmountText: null,
      issueDateText: '06/08/2026',
      sellerTaxpayer: {
        taxCode: '6001621201',
        name: 'Cty Trách nhiệm hữu hạn XNK TM và DV Mẫu',
        address: 'Buôn Kao',
      },
      buyerTaxpayer: {
        taxCode: '6001396732',
        name: 'Công ty Mua Mẫu',
        address: '123 Lê Lợi, TP Đà Nẵng',
      },
    },
  });
  assert.equal(res.status, 'MISMATCHED');
  assert.equal(res.fields.find((f) => f.key === 'sellerName').status, 'matched');
  assert.equal(res.fields.find((f) => f.key === 'sellerAddress').status, 'insufficient_data');
  assert.equal(res.fields.find((f) => f.key === 'buyerAddress').status, 'mismatched');
  const totalField = res.fields.find((f) => f.key === 'total');
  assert.equal(totalField.status, 'matched');
  assert.equal(totalField.provenance, 'portal_displayed');
  assert.equal(totalField.independentlyVerified, false);
  assert.equal(totalField.capturedValue, '10290000');

  // When contradicting buyer address is fixed to truncated prefix, status becomes VERIFIED
  const verifiedRes = reconcileXmlWithPortal({
    xmlData: {
      ...xml.data,
      sellerAddress: 'Buôn Kao, Phường Ea Kao, Tỉnh Đắk Lắk, Việt Nam',
      buyerAddress: 'Số 24 Hùng Vương, Quận 1, TP HCM',
    },
    xmlSupplied: {
      totalAmountText: '10.290.000',
      invoiceSymbol: 'C26THH',
      invoiceNumber: '00000028',
    },
    portalReturned: {
      verifiedByPortalResponse: true,
      totalAmountText: null,
      issueDateText: '06/08/2026',
      sellerTaxpayer: { taxCode: '6001621201', name: 'Công ty Cà Phê Mẫu', address: 'Buôn Kao' },
      buyerTaxpayer: {
        taxCode: '6001396732',
        name: 'Công ty Mua Mẫu',
        address: 'Số 24 Hùng Vương',
      },
    },
  });
  assert.equal(verifiedRes.status, 'INSUFFICIENT_DATA');
  assert.equal(verifiedRes.summary.schemaVersion, 2);
  assert.equal(verifiedRes.summary.matched, 8);
  assert.equal(verifiedRes.summary.insufficientData, 2);
  assert.equal(verifiedRes.summary.mismatched, 0);
});
