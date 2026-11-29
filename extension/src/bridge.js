(function initSmartBillBridge() {
  'use strict';

  const extApi = globalThis.browser ?? globalThis.chrome;
  if (!extApi?.runtime?.sendMessage) return;

  document.documentElement.dataset.smartbillConnectorReady = '0.1.0';

  function postToApp(type, extra = {}) {
    window.postMessage(
      {
        source: 'smartbill-connector',
        type,
        version: '0.1.0',
        ...extra,
      },
      window.location.origin,
    );
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.source !== 'smartbill-app') return;

    if (msg.type === 'SMARTBILL_CONNECTOR_PING') {
      postToApp('SMARTBILL_CONNECTOR_PONG');
      return;
    }

    if (msg.type === 'SMARTBILL_CONNECTOR_START' && msg.session) {
      try {
        const res = await extApi.runtime.sendMessage({
          type: 'START_CONNECTOR_SESSION',
          session: {
            ...msg.session,
            appOrigin: window.location.origin,
          },
        });
        postToApp('SMARTBILL_CONNECTOR_STARTED', { ok: Boolean(res?.ok), sessionId: msg.session.sessionId, tabId: res?.tabId || null, error: res?.error || null });
      } catch (e) {
        postToApp('SMARTBILL_CONNECTOR_STARTED', {
          ok: false,
          sessionId: msg.session.sessionId,
          error: e?.message || 'Không kết nối được với SmartBill Connector.',
        });
      }
    }
  });

  extApi.runtime.onMessage.addListener((message) => {
    if (message?.type === 'CONNECTOR_SESSION_STATUS') {
      postToApp('SMARTBILL_CONNECTOR_STATUS', {
        sessionId: message.sessionId,
        invoiceId: message.invoiceId,
        status: message.status,
      });
    }
  });

  postToApp('SMARTBILL_CONNECTOR_PONG');
})();
