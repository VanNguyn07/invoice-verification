import { request } from './api';
export const authService = {
  status: () => request('/auth/status'),
  me: () => request('/auth/me'),
  login: (body, mode = 'login') => request('/auth/' + mode, { method: 'POST', body }),
  logout: () => request('/auth/logout', { method: 'POST' }),
};
