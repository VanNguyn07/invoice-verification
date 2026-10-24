import { useEffect, useState } from 'react';
import { invoiceService } from '../services/invoice.service';
import { useResource } from './useResource';
export function useInvoice(id) {
  const r = useResource(() => invoiceService.detail(id), [id]),
    [draft, setDraft] = useState(null),
    [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState(''),
    [message, setMessage] = useState(''),
    [captcha, setCaptcha] = useState(null);
  useEffect(() => {
    if (r.data) setDraft(structuredClone(r.data.data));
    setCaptcha(null);
  }, [r.data?.id, r.data?.data_version, r.data?.processing_state]);
  useEffect(() => {
    if (!r.data || !['queued', 'processing'].includes(r.data.processing_state)) return;
    const timer = setInterval(() => void r.reload(true), 2000);
    return () => clearInterval(timer);
  }, [r.data?.processing_state, r.reload]);
  const dirty = !!draft && !!r.data && JSON.stringify(draft) !== JSON.stringify(r.data.data);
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
  const review = (action, reason) =>
    perform(
      () => invoiceService.review(id, action, reason, r.data.data_version),
      'Đã ghi nhận quyết định nội bộ và người thao tác.',
    );
  const retry = () => perform(() => invoiceService.retry(id), 'Đang xử lý lại tài liệu.');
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
    busy,
    actionError,
    message,
    captcha,
    update,
    updateItem,
    addItem,
    removeItem,
    save,
    review,
    retry,
    getCaptcha,
    verifyCompany,
    recordManual,
  };
}
