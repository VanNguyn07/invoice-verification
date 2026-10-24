import { SessionStore } from '../sessions.js';
import { createUpstreamClient, loadCaptcha, verify, upstreamError, URLS } from '../providers.js';
import { validateInput } from '../validation.js';
import { pool, transaction } from '../config/database.js';
import * as model from '../models/invoice.model.js';
import { owned, assertVersion } from './invoice.service.js';
import { querySnapshot } from './invoice-data.service.js';
import { fail } from '../lib/errors.js';
const store = new SessionStore();
export async function captcha(id, user, body) {
  const i = await owned(pool, id, user);
  assertVersion(i, body.version);
  if (i.review_state !== 'draft' || i.processing_state !== 'ready')
    fail('Tra MST khi hồ sơ đã xử lý và ở bản nháp.');
  if (typeof body.previousSessionId === 'string') {
    const p = store.entries.get(body.previousSessionId);
    if (p?.ownerId === user) store.entries.delete(body.previousSessionId);
  }
  const created = store.create('company', createUpstreamClient());
  Object.assign(created.entry, {
    ownerId: user,
    invoiceId: id,
    invoiceVersion: i.data_version,
    taxCode: i.data.sellerTaxCode,
  });
  try {
    return {
      sessionId: created.id,
      expiresAt: created.entry.expiresAt,
      ...(await loadCaptcha('company', created.entry)),
    };
  } catch (e) {
    store.entries.delete(created.id);
    throw upstreamError(e);
  }
}
export async function lookup(id, user, body) {
  const i = await owned(pool, id, user);
  assertVersion(i, body.version);
  if (i.review_state !== 'draft' || i.processing_state !== 'ready')
    fail('Hồ sơ chưa sẵn sàng hoặc đã chuyển xét duyệt.');
  const s = store.get(body.sessionId, 'company');
  if (s.ownerId !== user || s.invoiceId !== id)
    fail('Phiên CAPTCHA không thuộc hồ sơ.', 'SESSION_INVALID', 403);
  if (s.invoiceVersion !== i.data_version) {
    store.entries.delete(body.sessionId);
    fail('Dữ liệu đã thay đổi. Lấy CAPTCHA mới.', 'VERSION_CONFLICT', 409);
  }
  const input = validateInput('company', { taxCode: s.taxCode, captcha: body.captcha });
  store.consume(body.sessionId, 'company');
  let result;
  try {
    const raw = await verify('company', s, input);
    result = {
      outcome: raw.outcome,
      message: raw.message,
      company: raw.company || null,
      source: raw.source,
      httpStatus: raw.httpStatus,
      checkedAt: raw.checkedAt,
    };
  } catch (e) {
    const error = upstreamError(e);
    await record('UNAVAILABLE', { errorCode: error.code, message: error.message }).catch(() => {});
    throw error;
  }
  await record(result.outcome, result);
  return result;
  async function record(outcome, result) {
    await transaction(async (c) => {
      const latest = await owned(c, id, user, true);
      assertVersion(latest, body.version);
      if (latest.review_state !== 'draft') fail('Hồ sơ đã chuyển xét duyệt.', 'REVIEW_STATE', 409);
      await model.insertCheck(c, {
        id,
        user,
        version: i.data_version,
        kind: 'company',
        method: 'backend',
        outcome,
        source: URLS.companyPage,
        query: querySnapshot(i.data),
        result,
      });
    });
  }
}
