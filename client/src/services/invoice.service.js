import { request } from './api';
export const invoiceService = {
  list: (query = {}) => request('/invoices?' + new URLSearchParams(query)),
  detail: (id) => request('/invoices/' + id),
  dashboard: () => request('/dashboard'),
  history: () => request('/history'),
  settings: () => request('/settings'),
  upload: (file) => {
    const body = new FormData();
    body.append('file', file);
    return request('/invoices', { method: 'POST', body });
  },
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
