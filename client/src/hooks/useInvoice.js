import { useEffect, useState } from 'react';
import { invoiceService } from '../services/invoice.service';
import { useResource } from './useResource';
import { emptyBill, emptyBillItem, validateBillForm } from '../utils/bill';

function clonePurchaseBill(bill) {
  if (!bill) return null;
  return {
    sellerName: bill.sellerName || '',
    sellerTaxCode: bill.sellerTaxCode || '',
    source: bill.source === 'excel' ? 'excel' : 'manual',
    sourceFileName: bill.sourceFileName || null,
    items: (bill.items || []).map((it) => ({
      description: it.description || '',
      quantity: it.quantity ?? '',
      unitPrice: it.unitPrice ?? '',
      lineTotal: it.lineTotal ?? '',
      excelAmount: it.excelAmount ?? '',
    })),
  };
}

export function useInvoice(id) {
  const r = useResource(() => invoiceService.detail(id), [id]),
    [draft, setDraft] = useState(null),
    [billDraft, setBillDraft] = useState(null),
    [billFieldErrors, setBillFieldErrors] = useState({}),
    [billWarnings, setBillWarnings] = useState([]),
    [importingBill, setImportingBill] = useState(false),
    [billImportError, setBillImportError] = useState(''),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(''),
    [message, setMessage] = useState(''),
    [captcha, setCaptcha] = useState(null);

  useEffect(() => {
    if (r.data) {
      setDraft(structuredClone(r.data.data));
      setBillDraft(clonePurchaseBill(r.data.purchaseBill));
      setBillFieldErrors({});
      setBillWarnings([]);
      setBillImportError('');
    }
    setCaptcha(null);
  }, [r.data?.id, r.data?.data_version, r.data?.processing_state, r.data?.purchaseBill?.data_version]);

  useEffect(() => {
    if (!r.data || !['queued', 'processing'].includes(r.data.processing_state)) return;
    const timer = setInterval(() => void r.reload(true), 2000);
    return () => clearInterval(timer);
  }, [r.data?.processing_state, r.reload]);

  const dirty = !!draft && !!r.data && JSON.stringify(draft) !== JSON.stringify(r.data.data);
  const savedBillComparable = r.data?.purchaseBill
    ? JSON.stringify(clonePurchaseBill(r.data.purchaseBill))
    : null;
  const billDirty = !!billDraft && JSON.stringify(billDraft) !== savedBillComparable;

  const update = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const updateItem = (i, key, value) =>
    setDraft((d) => ({
      ...d,
      items: d.items.map((it, n) => (i === n ? { ...it, [key]: value } : it)),
    }));
  const addItem = () =>
    setDraft((d) => ({
      ...d,
      items: [
        ...(d.items || []),
        {
          description: '',
          unit: '',
          quantity: '',
          unitPrice: '',
          amount: '',
          taxRate: d.taxRate || '',
          taxAmount: '',
        },
      ],
    }));
  const removeItem = (i) => setDraft((d) => ({ ...d, items: d.items.filter((_, n) => n !== i) }));

  const startBill = () => {
    setBillDraft(emptyBill());
    setBillFieldErrors({});
    setBillWarnings([]);
    setBillImportError('');
  };

  const updateBill = (key, value) => {
    setBillDraft((b) => (b ? { ...b, [key]: value } : b));
    setBillFieldErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      delete next.seller;
      delete next.sellerName;
      delete next.sellerTaxCode;
      return next;
    });
  };

  const updateBillItem = (i, key, value) => {
    setBillDraft((b) =>
      b
        ? {
            ...b,
            items: b.items.map((it, n) => (i === n ? { ...it, [key]: value } : it)),
          }
        : b,
    );
    setBillFieldErrors((prev) => {
      const next = { ...prev };
      delete next[`items.${i}.${key}`];
      delete next.items;
      delete next.totalAmount;
      return next;
    });
  };

  const addBillItem = () => {
    setBillDraft((b) => (b ? { ...b, items: [...b.items, emptyBillItem()] } : b));
    setBillFieldErrors((prev) => {
      const next = { ...prev };
      delete next.items;
      delete next.totalAmount;
      return next;
    });
  };

  const removeBillItem = (i) => {
    setBillDraft((b) => {
      if (!b || b.items.length <= 1) return b;
      return { ...b, items: b.items.filter((_, n) => n !== i) };
    });
    setBillFieldErrors({});
    setBillWarnings((prev) => prev.filter((w) => w.rowIndex !== i));
  };

  async function importBillExcel(file) {
    setImportingBill(true);
    setBillImportError('');
    setActionError('');
    try {
      const res = await invoiceService.importBillExcel(file);
      const imported = res.bill || emptyBill();
      setBillDraft({
        sellerName: imported.sellerName || '',
        sellerTaxCode: imported.sellerTaxCode || '',
        source: 'excel',
        sourceFileName: imported.sourceFileName || file.name,
        items: imported.items?.length ? imported.items : [emptyBillItem()],
      });
      setBillFieldErrors(res.fieldErrors || {});
      setBillWarnings(res.warnings || []);
    } catch (e) {
      setBillImportError(e.message);
    } finally {
      setImportingBill(false);
    }
  }

  async function perform(fn, success) {
    setBusy(true);
    setActionError('');
    setMessage('');
    try {
      const result = await fn();
      await r.reload(true);
      if (success) setMessage(success);
      return result;
    } catch (e) {
      setActionError(e.message);
      if (e.diagnostics?.fieldErrors) setBillFieldErrors(e.diagnostics.fieldErrors);
      if (e.code === 'VERSION_CONFLICT') await r.reload(true);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    perform(
      () => invoiceService.save(id, draft, r.data.data_version),
      'Đã lưu dữ liệu và kiểm tra lại. Kết quả đối chiếu cũ được giữ trong lịch sử.',
    );

  const saveBill = async () => {
    const validation = validateBillForm(billDraft);
    if (!validation.valid) {
      setBillFieldErrors(validation.fieldErrors);
      setActionError('Bill mua hàng chưa hợp lệ. Kiểm tra các trường được đánh dấu.');
      return null;
    }
    setBillFieldErrors({});
    const version = r.data?.purchaseBill?.data_version ?? null;
    return perform(
      () => invoiceService.saveBill(id, validation.normalizedBill, version),
      version
        ? 'Đã lưu bill mua hàng phiên bản mới. Bấm “Đối chiếu lại” để cập nhật kết quả đối chiếu.'
        : 'Đã lưu bill mua hàng và tự động đối chiếu với hóa đơn.',
    );
  };

  const rerunBillReconciliation = () =>
    perform(
      () =>
        invoiceService.rerunBillReconciliation(id, {
          billVersion: r.data?.purchaseBill?.data_version,
          invoiceVersion: r.data?.data_version,
        }),
      'Đã chạy lại đối chiếu bill mua hàng và lưu vào lịch sử.',
    );

  const review = (action, reason) =>
    perform(
      () => invoiceService.review(id, action, reason, r.data.data_version),
      'Đã ghi nhận quyết định nội bộ và người thao tác.',
    );
  const retry = () => perform(() => invoiceService.retry(id), 'Đang xử lý lại tài liệu.');
  // Captcha and manual verification
  async function getCaptcha() {
    const result = await perform(() =>
      invoiceService.captcha(id, r.data.data_version, captcha?.sessionId),
    );
    if (result) setCaptcha(result);
  }
  async function verifyCompany(code) {
    const session = captcha;
    setCaptcha(null);
    return perform(
      () =>
        invoiceService.company(id, {
          version: r.data.data_version,
          sessionId: session?.sessionId,
          captcha: code,
        }),
      'Đã ghi nhận phản hồi tra cứu MST.',
    );
  }
  const recordManual = (values) =>
    perform(
      () => invoiceService.manual(id, { ...values, version: r.data.data_version }),
      'Đã lưu kết quả người dùng đối chiếu thủ công.',
    );

  return {
    ...r,
    invoice: r.data,
    draft,
    dirty,
    billDraft,
    billDirty,
    billFieldErrors,
    billWarnings,
    importingBill,
    billImportError,
    busy,
    actionError,
    message,
    captcha,
    update,
    updateItem,
    addItem,
    removeItem,
    startBill,
    updateBill,
    updateBillItem,
    addBillItem,
    removeBillItem,
    importBillExcel,
    save,
    saveBill,
    rerunBillReconciliation,
    review,
    retry,
    getCaptcha,
    verifyCompany,
    recordManual,
  };
}
