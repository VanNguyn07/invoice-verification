import { useEffect, useRef, useState } from 'react';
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
  const consentPrompted = useRef(new Set());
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
    [captcha, setCaptcha] = useState(null),
    [connectorState, setConnectorState] = useState(() => ({
      detected:
        typeof document !== 'undefined' &&
        document.documentElement?.dataset?.smartbillConnectorReady != null,
      status: 'idle',
      sessionId: null,
      message: '',
      error: '',
    }));

  useEffect(() => {
    function onMessage(event) {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || msg.source !== 'smartbill-connector') return;

      if (msg.type === 'SMARTBILL_CONNECTOR_PONG') {
        setConnectorState((prev) => ({ ...prev, detected: true }));
        return;
      }
      if (msg.type === 'SMARTBILL_CONNECTOR_STARTED') {
        setConnectorState((prev) => ({
          ...prev,
          detected: true,
          status: msg.ok ? 'waiting' : 'error',
          sessionId: msg.sessionId || prev.sessionId,
          message: msg.ok ? 'Đã mở Cổng thuế qua SmartBill Connector.' : '',
          error: msg.ok ? '' : msg.error || 'Không mở được Cổng thuế qua SmartBill Connector.',
        }));
        return;
      }
      if (msg.type === 'SMARTBILL_CONNECTOR_STATUS' && (!msg.invoiceId || msg.invoiceId === id)) {
        const st = msg.status || {};
        setConnectorState((prev) => ({
          ...prev,
          detected: true,
          status: st.state || prev.status,
          sessionId: msg.sessionId || prev.sessionId,
          message: st.state === 'error' ? '' : st.message || '',
          error: st.state === 'error' ? st.message || 'Lỗi đồng bộ từ SmartBill Connector.' : '',
        }));
        if (st.state === 'synced') {
          void r.reload(true);
        }
      }
    }
    window.addEventListener('message', onMessage);
    window.postMessage(
      { source: 'smartbill-app', type: 'SMARTBILL_CONNECTOR_PING' },
      window.location.origin,
    );
    return () => window.removeEventListener('message', onMessage);
  }, [id, r.reload]);

  useEffect(() => {
    if (r.data) {
      setDraft(structuredClone(r.data.data));
      setBillDraft(clonePurchaseBill(r.data.purchaseBill));
      setBillFieldErrors({});
      setBillWarnings([]);
      setBillImportError('');
    }
    setCaptcha(null);
  }, [
    r.data?.id,
    r.data?.data_version,
    r.data?.processing_state,
    r.data?.purchaseBill?.data_version,
  ]);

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
      'Đã lưu bill mua hàng và cập nhật đối chiếu bổ sung.',
    );
  };

  const removeBill = () =>
    perform(async () => {
      const res = await invoiceService.removeBill(id);
      setBillDraft(null);
      return res;
    }, 'Đã gỡ bill mua hàng khỏi hồ sơ.');

  const clearBillDraft = () => {
    if (!r.data?.purchaseBill) {
      setBillDraft(null);
      setBillFieldErrors({});
      setBillWarnings([]);
      setBillImportError('');
    }
  };

  const replaceXml = (file) =>
    perform(
      () => invoiceService.replaceXml(id, file, r.data?.data_version),
      'Đã cập nhật XML tham chiếu và tự động đối chiếu lại với dữ liệu PDF.',
    );

  const rerunBillReconciliation = () =>
    perform(
      () =>
        invoiceService.rerunBillReconciliation(id, {
          billVersion: r.data?.purchaseBill?.data_version,
          invoiceVersion: r.data?.data_version,
        }),
      'Đã chạy lại đối chiếu bill mua hàng và lưu vào lịch sử.',
    );

  async function startConnectorVerification() {
    setBusy(true);
    setActionError('');
    setMessage('');
    try {
      const session = await invoiceService.createConnectorSession(id);
      setConnectorState((prev) => ({
        ...prev,
        status: 'starting',
        sessionId: session.sessionId,
        message: 'Đang kết nối với SmartBill Connector...',
        error: '',
      }));
      window.postMessage(
        {
          source: 'smartbill-app',
          type: 'SMARTBILL_CONNECTOR_START',
          session: {
            ...session,
            invoiceId: id,
            submissionEndpoint: `${window.location.origin}/api/connector/submissions`,
          },
        },
        window.location.origin,
      );
      await r.reload(true);
      return session;
    } catch (e) {
      setActionError(e.message);
      setConnectorState((prev) => ({ ...prev, status: 'error', error: e.message }));
      return null;
    } finally {
      setBusy(false);
    }
  }

  const review = (action, reason) =>
    perform(
      () => invoiceService.review(id, action, reason, r.data.data_version),
      'Đã ghi nhận quyết định nội bộ và người thao tác.',
    );
  async function retry() {
    const confirm = () =>
      window.confirm('Cho phép gửi tài liệu này tới Google Gemini để trích xuất hóa đơn?');
    setBusy(true);
    setActionError('');
    setMessage('');
    try {
      let consent = false;
      if (r.data?.extractionError?.code === 'AI_CONSENT_REQUIRED') {
        if (!confirm()) return null;
        consent = true;
      }
      let result;
      try {
        result = await invoiceService.retry(id, consent);
      } catch (error) {
        if (error.code !== 'AI_CONSENT_REQUIRED' || consent) throw error;
        if (!confirm()) return null;
        result = await invoiceService.retry(id, true);
      }
      await r.reload(true);
      setMessage('Đang xử lý lại tài liệu.');
      return result;
    } catch (error) {
      setActionError(error.message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const failure = r.data?.extractionError;
    if (r.data?.processing_state !== 'failed' || failure?.code !== 'AI_CONSENT_REQUIRED') return;
    const key = `${id}:${failure.id}`;
    if (consentPrompted.current.has(key)) return;
    consentPrompted.current.add(key);
    void retry();
  }, [id, r.data?.processing_state, r.data?.extractionError?.id]);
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
    removeBill,
    clearBillDraft,
    replaceXml,
    rerunBillReconciliation,
    startConnectorVerification,
    connectorState,
    review,
    retry,
    getCaptcha,
    verifyCompany,
    recordManual,
  };
}
