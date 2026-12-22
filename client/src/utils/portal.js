export const PORTAL_OUTCOME_LABELS = {
  FOUND: 'MST đang hoạt động',
  MATCH: 'Khớp trên Cổng thuế',
  MISMATCH: 'Không khớp / Bị hủy',
  NOT_FOUND: 'Không tồn tại trên Cổng thuế',
  CAPTCHA_REJECTED: 'Sai mã CAPTCHA',
  UNAVAILABLE: 'Chưa xác định',
  UNRECOGNIZED_RESPONSE: 'Chưa đọc được phản hồi',
  ERROR: 'Chưa xác định trạng thái',
};

/**
 * Returns the latest `xml_portal` check that is still valid for the active
 * invoice data version and active XML file version/hash.
 */
export function getActiveXmlPortalCheck(invoice) {
  if (!invoice) return null;
  const checks = invoice.checks || [];
  const xmlRef = invoice.xmlReference || null;
  for (const chk of checks) {
    if (chk.kind !== 'xml_portal') continue;
    if (
      chk.invoice_version != null &&
      invoice.data_version != null &&
      chk.invoice_version !== invoice.data_version
    ) {
      continue;
    }
    const r = chk.result || {};
    if (chk.method === 'extension_dom' || r.xmlVersion != null || r.xmlSha256) {
      if (!xmlRef) continue;
      if (r.xmlVersion != null && xmlRef.version != null && r.xmlVersion !== xmlRef.version) {
        continue;
      }
      if (r.xmlSha256 && xmlRef.xml_sha256 && r.xmlSha256 !== xmlRef.xml_sha256) {
        continue;
      }
    }
    return chk;
  }
  return null;
}

/**
 * Returns true if the invoice had a previous Tax Portal check on an older XML file.
 */
export function hasSupersededXmlPortalCheck(invoice) {
  if (!invoice?.xmlReference) return false;
  if (getActiveXmlPortalCheck(invoice)) return false;
  return (invoice.checks || []).some((c) => c.kind === 'xml_portal');
}

const HISTORY_KIND_LABELS = {
  company: 'Kiểm tra người bán',
  xml_portal: 'Kiểm tra trên Cổng thuế',
  invoice: 'Kiểm tra trên Cổng thuế',
};

const HISTORY_SOURCE_LABELS = {
  extension_dom: 'Cổng thông tin hóa đơn điện tử',
  gdt: 'Cổng tra cứu người nộp thuế',
  backend: 'Cổng tra cứu người nộp thuế',
  manual: 'Cập nhật thủ công',
};

function containsTechnicalJargon(text) {
  return /\b(DOM|API|backend|extension_dom|provenance|browser_assisted_dom|playwright|puppeteer)\b/i.test(
    String(text || ''),
  );
}

/**
 * Formats a verification check into concise end-user Vietnamese without internal jargon.
 */
export function formatVerificationHistoryEntry(check, invoice) {
  const outcomeLabel = PORTAL_OUTCOME_LABELS[check.outcome] || 'Chưa xác định';
  const title = HISTORY_KIND_LABELS[check.kind] || 'Kiểm tra thông tin';
  const sourceLabel =
    check.kind === 'company' && check.result?.reusedFromConnector
      ? 'Từ kết quả Cổng thuế'
      : HISTORY_SOURCE_LABELS[check.method] || 'Hệ thống kiểm tra';

  const xmlRef = invoice?.xmlReference || null;
  const r = check.result || {};
  const isOutdatedVersion =
    (check.invoice_version != null &&
      invoice?.data_version != null &&
      check.invoice_version !== invoice.data_version) ||
    (check.kind === 'xml_portal' &&
      xmlRef &&
      ((r.xmlVersion != null && r.xmlVersion !== xmlRef.version) ||
        (r.xmlSha256 && xmlRef.xml_sha256 && r.xmlSha256 !== xmlRef.xml_sha256)));

  let summary = '';
  if (check.kind === 'xml_portal') {
    if (check.outcome === 'MATCH') {
      summary = 'Cổng thuế ghi nhận thông tin hóa đơn khớp.';
    } else if (check.outcome === 'MISMATCH') {
      summary = 'Có thông tin sai lệch hoặc hóa đơn không còn hiệu lực trên Cổng thuế.';
    } else if (check.outcome === 'NOT_FOUND') {
      summary = 'Không tìm thấy hoặc không khớp hóa đơn trên Cổng thuế.';
    } else {
      summary = 'Chưa thể xác nhận kết quả kiểm tra hóa đơn.';
    }
  } else if (check.kind === 'company') {
    const companyObj = r.company || {};
    const taxpayerName = r.name || companyObj.name ? `${r.name || companyObj.name} — ` : '';
    const taxpayerStatus = r.status || companyObj.taxStatus || outcomeLabel;
    summary = `${taxpayerName}${taxpayerStatus}`;
  } else {
    summary = outcomeLabel;
  }

  const rawNote = String(check.note || '').trim();
  if (
    rawNote &&
    !containsTechnicalJargon(rawNote) &&
    check.kind !== 'xml_portal' &&
    check.kind !== 'company'
  ) {
    summary = rawNote;
  }

  return {
    id: check.id,
    title,
    sourceLabel,
    outcome: check.outcome,
    outcomeLabel,
    summary,
    isOutdatedVersion: Boolean(isOutdatedVersion),
    checkedAt: check.checked_at,
    evidenceDocumentId: check.evidence_document_id || null,
  };
}
