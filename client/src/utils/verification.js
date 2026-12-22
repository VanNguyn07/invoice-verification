import { getActiveXmlPortalCheck } from './portal.js';

const portalWarnings = {
  NOT_FOUND: 'Không tồn tại hóa đơn trên Cổng thuế.',
  MISMATCH: 'Thông tin hóa đơn không khớp trên Cổng thuế.',
  CAPTCHA_REJECTED: 'Mã CAPTCHA không hợp lệ.',
  ERROR: 'Lỗi kết nối Cổng thuế.',
  UNAVAILABLE: 'Cổng thuế chưa có kết quả.',
  UNRECOGNIZED_RESPONSE: 'Chưa đọc được phản hồi từ Cổng thuế.',
};
const signatureWarnings = {
  invalid: 'Chữ ký số hoặc dữ liệu không khớp',
  unsigned: 'Không có chữ ký số',
  unsupported: 'Chưa hỗ trợ kiểm tra chữ ký số',
  unverified: 'Chưa có kết quả kiểm tra chữ ký số',
};
const isCurrent = (version, current) => version == null || version === current;

// Presentation only: keep document, signature and portal results independent.
export function invoiceVerificationMessage(invoice, dirty = false) {
  const pendingPortal = { status: 'pending', text: 'Vui lòng kiểm tra hóa đơn trên Cổng thuế.' };
  const portal = getActiveXmlPortalCheck(invoice);
  const warning = (text) => ({
    status: 'warning',
    text,
    ...(portal?.outcome !== 'MATCH' ? { prompt: pendingPortal.text } : {}),
  });
  if (portal && portal.outcome !== 'MATCH') {
    return warning(portalWarnings[portal.outcome] || 'Chưa có kết quả kiểm tra Cổng thuế.');
  }
  const signature = invoice?.xmlReference
    ? invoice.xmlReference.extras?.signatureVerification
    : invoice?.extraction?.metadata?.signatureVerification;
  if (signature && signature.status !== 'valid') {
    return warning(signatureWarnings[signature.status] || signatureWarnings.unverified);
  }
  const entries = signature?.signatures || [];
  const signaturePassed =
    signature?.status === 'valid' &&
    signature.integrity === 'valid' &&
    entries.length > 0 &&
    entries.every((entry) => entry.status === 'valid') &&
    entries.some((entry) => entry.role === 'seller' && entry.coversInvoice);
  if (signature && !signaturePassed) return warning(signatureWarnings.unverified);

  const currentSources = new Map();
  for (const check of invoice?.checks || []) {
    if (
      !['company', 'invoice'].includes(check.kind) ||
      check.invoice_version !== invoice.data_version ||
      currentSources.has(check.kind)
    )
      continue;
    currentSources.set(check.kind, check);
  }
  if (
    [...currentSources.values()].some((check) =>
      [
        'MISMATCH',
        'NOT_FOUND',
        'CAPTCHA_REJECTED',
        'ERROR',
        'UNAVAILABLE',
        'UNRECOGNIZED_RESPONSE',
      ].includes(check.outcome),
    )
  ) {
    return warning('Kết quả nguồn kiểm tra đang không khớp.');
  }
  if (!portal) return pendingPortal;
  if (
    dirty ||
    invoice?.processing_state !== 'ready' ||
    invoice?.validation_state !== 'passed' ||
    (invoice.findings || []).some((finding) => finding.severity === 'error')
  ) {
    return warning('Vui lòng hoàn tất kiểm tra dữ liệu hóa đơn.');
  }
  if (!signaturePassed) return warning(signatureWarnings.unverified);
  const reconciliation = invoice.xmlReconciliation;
  if (
    invoice.mime_type === 'application/pdf' &&
    (!reconciliation ||
      reconciliation.status !== 'MATCHED' ||
      !isCurrent(reconciliation.invoice_version, invoice.data_version) ||
      !isCurrent(reconciliation.xml_version, invoice.xmlReference?.version) ||
      (reconciliation.fields || []).some(
        (field) => field.critical && !['matched', 'not_applicable'].includes(field.status),
      ) ||
      (reconciliation.items || []).some((item) => item.status !== 'matched'))
  ) {
    return warning('Vui lòng hoàn tất đối chiếu PDF và XML.');
  }
  const portalRec = portal.result?.portalXmlReconciliation;
  if (
    portal.result?.failure ||
    portal.result?.portalReturned?.verifiedByPortalResponse === false ||
    portal.result?.portalReturned?.digitalSignatures?.seller?.statusValid === false ||
    portal.result?.portalReturned?.digitalSignatures?.crlValid === false ||
    portalRec?.status === 'MISMATCHED' ||
    (portalRec?.fields || []).some(
      (field) => field.critical && !['matched', 'not_applicable'].includes(field.status),
    )
  ) {
    return warning('Kết quả Cổng thuế còn thông tin cần kiểm tra.');
  }
  if (invoice.purchaseBill) {
    const bill = invoice.billReconciliation;
    if (bill?.status !== 'MATCHED' || bill.stale === true) {
      return warning('Bill mua hàng còn thông tin cần đối chiếu.');
    }
  }
  return { status: 'success', text: 'Hóa đơn đáp ứng các điều kiện kiểm tra.' };
}
