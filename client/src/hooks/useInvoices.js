import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { invoiceService } from '../services/invoice.service';
import { useResource } from './useResource';
export function useInvoices() {
  const [q, setQ] = useState(''),
    [status, setStatus] = useState(''),
    [page, setPage] = useState(1),
    [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);
  const resource = useResource(
    () => invoiceService.list({ q: search, status, page }),
    [search, status, page],
  );
  return {
    ...resource,
    q,
    setQ,
    status,
    setStatus: (v) => {
      setStatus(v);
      setPage(1);
    },
    page,
    setPage,
  };
}
export function useUpload() {
  const navigate = useNavigate(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function upload(file, bill = null, xmlFile = null, cloudAiConsent = false) {
    if (!file) {
      setError('Chọn một tài liệu trước khi tiếp tục.');
      return null;
    }
    setBusy(true);
    setError('');
    try {
      const result = await invoiceService.upload(file, bill, xmlFile, cloudAiConsent);
      navigate('/invoices/' + result.id);
      return result;
    } catch (e) {
      setError(e.message);
      return { error: e };
    } finally {
      setBusy(false);
    }
  }
  return { upload, busy, error, setError };
}
export const useDashboard = () => useResource(() => invoiceService.dashboard(), []);
export function useHistory() {
  const [page, setPage] = useState(1);
  const resource = useResource(() => invoiceService.history({ page }), [page]);
  return { ...resource, page, setPage };
}
export const useSettings = () => useResource(() => invoiceService.settings(), []);
