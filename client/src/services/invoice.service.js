import { request } from './api';
export const invoiceService = {
  list: (query = {}) => request('/invoices?' + new URLSearchParams(query)),
  detail: (id) => request('/invoices/' + id),
  dashboard: () => request('/dashboard'),
  history: (query = {}) => {
    const qs = new URLSearchParams(query).toString();
    return request('/history' + (qs ? '?' + qs : ''));
  },
  settings: () => request('/settings'),
  upload: (file, bill = null) => {
    const body = new FormData();
    body.append('file', file);
    if (bill) body.append('bill', JSON.stringify(bill));
    return request('/invoices', { method: 'POST', body });
  },
  importBillExcel: (file) => {
    const body = new FormData();
    body.append('file', file);
    return request('/bills/import-excel', { method: 'POST', body });
  },
  saveBill: (id, bill, version) =>
    request(`/invoices/${id}/bill`, { method: 'PUT', body: { bill, version } }),
  rerunBillReconciliation: (id, versions = {}) =>
    request(`/invoices/${id}/bill-reconciliation/rerun`, { method: 'POST', body: versions }),
  save: (id, data, version) =>
    request('/invoices/' + id, { method: 'PUT', body: { data, version } }),
  review: (id, action, reason, version) =>
    request(`/invoices/${id}/review`, { method: 'POST', body: { action, reason, version } }),
  retry: (id) => request(`/invoices/${id}/retry`, { method: 'POST' }),

  captcha: (id, version, previousSessionId) =>
    request(`/invoices/${id}/company/captcha`, {
      method: 'POST',
      body: { version, previousSessionId },
    }),

  company: (id, body) => request(`/invoices/${id}/company/verify`, { method: 'POST', body }),
  
  manual: (id, { evidence, ...values }) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(values)) body.append(k, v ?? '');
    if (evidence) body.append('evidence', evidence);
    return request(`/invoices/${id}/manual-verification`, { method: 'POST', body });
  },
  documentUrl: (id) => '/api/documents/' + id,
};
