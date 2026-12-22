(function initSmartBillBackground() {
  'use strict';

  const extApi = globalThis.browser ?? globalThis.chrome;
  if (!extApi?.runtime?.onMessage) return;

  const TAB_KEY_PREFIX = 'tabResult:';
  const SESSION_KEY_PREFIX = 'tabSession:';
  const TRANSFER_KEY_PREFIX = 'tabTransfer:';
  const inFlightByTab = new Set();

  const tabKey = (tabId) => `${TAB_KEY_PREFIX}${tabId}`;
  const sessionKey = (tabId) => `${SESSION_KEY_PREFIX}${tabId}`;
  const transferKey = (tabId) => `${TRANSFER_KEY_PREFIX}${tabId}`;

  async function setBadge(tabId, text, color = '#1b523d') {
    if (!extApi.action || tabId == null) return;
    try {
      await extApi.action.setBadgeText({ text, tabId });
      if (text) {
        await extApi.action.setBadgeBackgroundColor({ color, tabId });
      }
    } catch {
      // Tab may already be closed
    }
  }

  async function notifySourceTab(session, status) {
    if (!session?.sourceTabId || !extApi.tabs?.sendMessage) return;
    try {
      await extApi.tabs.sendMessage(session.sourceTabId, {
        type: 'CONNECTOR_SESSION_STATUS',
        sessionId: session.sessionId,
        invoiceId: session.invoiceId,
        status,
      });
    } catch {
      // Source SmartBill tab may have navigated or closed
    }
  }

  async function setTransferState(tabId, session, transfer) {
    if (tabId == null) return;
    const payload = { ...transfer, updatedAt: new Date().toISOString() };
    await extApi.storage.local.set({ [transferKey(tabId)]: payload });
    await notifySourceTab(session, payload);
  }

  async function submitBoundSessionIfPresent(tabId, result) {
    if (tabId == null || inFlightByTab.has(tabId)) return;
    const sKey = sessionKey(tabId);
    const data = await extApi.storage.local.get(sKey);
    const session = data?.[sKey];
    if (!session || !session.token || !session.submissionEndpoint) return;

    if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) {
      await extApi.storage.local.remove(sKey);
      await setTransferState(tabId, session, {
        state: 'error',
        code: 'CONNECTOR_SESSION_EXPIRED',
        message: 'Phiên kiểm tra đã hết hạn. Hãy mở lại phiên mới từ SmartBill.',
      });
      await setBadge(tabId, 'ERR', '#b42318');
      return;
    }

    inFlightByTab.add(tabId);
    await setTransferState(tabId, session, {
      state: 'sending',
      message: 'Đang gửi kết quả từ Cổng thuế về SmartBill...',
    });

    try {
      const response = await fetch(session.submissionEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: session.token,
          payload: {
            ...result,
            binding: { sessionId: session.sessionId, xmlSha256: session.xmlSha256 },
          },
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const errCode = body?.error?.code || body?.code || 'SUBMISSION_FAILED';
        const errMessage =
          body?.error?.message || body?.message || 'Không gửi được kết quả về SmartBill.';
        const terminalCodes = [
          'CONNECTOR_SESSION_USED',
          'CONNECTOR_SESSION_EXPIRED',
          'CONNECTOR_SESSION_STALE',
          'CONNECTOR_SESSION_INVALID',
          'CONNECTOR_REPLAY_DETECTED',
        ];
        if (terminalCodes.includes(errCode)) {
          await extApi.storage.local.remove(sKey);
        }
        await setTransferState(tabId, session, {
          state: 'error',
          code: errCode,
          message: errMessage,
        });
        await setBadge(tabId, 'ERR', '#b42318');
        return;
      }

      await extApi.storage.local.remove(sKey);
      await setTransferState(tabId, session, {
        state: 'synced',
        message: 'Đã chuyển kết quả kiểm tra Cổng thuế về hồ sơ SmartBill.',
        result: body,
      });
      await setBadge(tabId, 'SYNC', '#143a29');
    } catch {
      await setTransferState(tabId, session, {
        state: 'error',
        code: 'NETWORK_ERROR',
        message: 'Không kết nối được tới máy chủ SmartBill. Có thể xuất JSON để lưu tạm.',
      });
      await setBadge(tabId, 'ERR', '#b42318');
    } finally {
      inFlightByTab.delete(tabId);
    }
  }

  async function saveTabState(tabId, result) {
    if (tabId == null || !result) return;
    await extApi.storage.local.set({ [tabKey(tabId)]: result });
    await setBadge(tabId, 'OK');
    await submitBoundSessionIfPresent(tabId, result);
  }

  async function clearTabState(tabId, { clearSession = false } = {}) {
    if (tabId == null) return;
    const keys = [tabKey(tabId), transferKey(tabId)];
    if (clearSession) keys.push(sessionKey(tabId));
    await extApi.storage.local.remove(keys);
    await setBadge(tabId, '');
  }

  async function startConnectorSession(session, senderTabId) {
    if (!session?.token || !session?.portalUrl) {
      return { ok: false, error: 'Thiếu thông tin phiên kết nối SmartBill.' };
    }
    const createdTab = await extApi.tabs.create({
      url: session.portalUrl,
      active: true,
    });
    const portalTabId = createdTab?.id;
    if (portalTabId == null) {
      return { ok: false, error: 'Không mở được tab Cổng thuế.' };
    }
    const submissionEndpoint =
      session.submissionEndpoint || `${session.appOrigin || ''}/api/connector/submissions`;
    const bound = {
      sessionId: session.sessionId,
      token: session.token,
      submissionEndpoint,
      portalUrl: session.portalUrl,
      expectedIdentity: session.expectedIdentity || {},
      xmlSha256: session.xmlSha256,
      expiresAt: session.expiresAt,
      invoiceId: session.invoiceId,
      sourceTabId: senderTabId ?? null,
    };
    await extApi.storage.local.set({
      [sessionKey(portalTabId)]: bound,
      [transferKey(portalTabId)]: {
        state: 'waiting',
        message: 'Đã gắn kết với hồ sơ SmartBill. Tải XML và nhập CAPTCHA trên Cổng thuế.',
        updatedAt: new Date().toISOString(),
      },
    });
    await setBadge(portalTabId, 'WAIT', '#3f6212');
    return { ok: true, tabId: portalTabId };
  }

  async function pruneOrphanedResults() {
    try {
      const [allStored, openTabs] = await Promise.all([
        extApi.storage.local.get(null),
        extApi.tabs?.query ? extApi.tabs.query({}) : Promise.resolve([]),
      ]);
      const openIds = new Set((openTabs || []).map((t) => t?.id).filter((id) => id != null));
      const keysToRemove = [];
      for (const key of Object.keys(allStored || {})) {
        if (key === 'lastResult') {
          keysToRemove.push(key);
          continue;
        }
        const prefix = [TAB_KEY_PREFIX, SESSION_KEY_PREFIX, TRANSFER_KEY_PREFIX].find((p) =>
          key.startsWith(p),
        );
        if (prefix) {
          const id = Number(key.slice(prefix.length));
          if (!Number.isInteger(id) || !openIds.has(id)) {
            keysToRemove.push(key);
          }
        }
      }
      if (keysToRemove.length) {
        await extApi.storage.local.remove(keysToRemove);
      }
    } catch {
      // Ignore cleanup errors during startup
    }
  }

  extApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const senderTabId = sender?.tab?.id;

    if (message?.type === 'START_CONNECTOR_SESSION') {
      void startConnectorSession(message.session, senderTabId).then(sendResponse);
      return true;
    }

    if (message?.type === 'TAB_RESULT_UPDATED' && senderTabId != null) {
      void saveTabState(senderTabId, message.result).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message?.type === 'TAB_RESULT_CLEARED' && senderTabId != null) {
      void clearTabState(senderTabId, { clearSession: false }).then(() =>
        sendResponse({ ok: true }),
      );
      return true;
    }

    if (message?.type === 'CLEAR_TAB_RESULT' && message.tabId != null) {
      void clearTabState(message.tabId, { clearSession: false }).then(() =>
        sendResponse({ ok: true }),
      );
      return true;
    }

    return false;
  });

  if (extApi.tabs?.onRemoved) {
    extApi.tabs.onRemoved.addListener((tabId) => {
      void clearTabState(tabId, { clearSession: true });
    });
  }

  if (extApi.tabs?.onUpdated) {
    extApi.tabs.onUpdated.addListener((tabId, changeInfo) => {
      let portalOrigin = false;
      try {
        portalOrigin = new URL(changeInfo?.url).origin === 'https://hoadondientu.gdt.gov.vn';
      } catch {
        /* loading event may omit URL */
      }
      if (changeInfo?.url && !portalOrigin) {
        void clearTabState(tabId, { clearSession: true });
      } else if (changeInfo?.status === 'loading') {
        void clearTabState(tabId, { clearSession: false });
      }
    });
  }

  if (extApi.runtime.onStartup) {
    extApi.runtime.onStartup.addListener(() => {
      void pruneOrphanedResults();
    });
  }

  void pruneOrphanedResults();
})();
