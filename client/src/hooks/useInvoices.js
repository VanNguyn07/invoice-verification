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
  async function upload(file) {
    if (!file) {
      setError('Chọn một tài liệu trước khi tiếp tục.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await invoiceService.upload(file);
      navigate('/invoices/' + result.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return { upload, busy, error };
}
export const useDashboard = () => useResource(() => invoiceService.dashboard(), []);
export const useHistory = () => useResource(() => invoiceService.history(), []);
export const useSettings = () => useResource(() => invoiceService.settings(), []);
