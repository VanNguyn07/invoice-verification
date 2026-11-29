(function initSmartBillContent() {
  'use strict';

  const extApi = globalThis.browser ?? globalThis.chrome;
  const parser = globalThis.SmartBillParser;
  if (!extApi || !parser) return;

  let lastFingerprint = null;
  let debounceTimer = null;

  async function sendRuntimeMessage(payload) {
    try {
      await extApi.runtime.sendMessage(payload);
    } catch {
      // Ignore if background event page is not awake yet
    }
  }

  async function persistResult(result, { forceSync = false } = {}) {
    if (!result) {
      if (lastFingerprint !== null || forceSync) {
        lastFingerprint = null;
        await sendRuntimeMessage({ type: 'TAB_RESULT_CLEARED' });
      }
      return null;
    }

    if (forceSync || result.fingerprint !== lastFingerprint) {
      lastFingerprint = result.fingerprint;
      await sendRuntimeMessage({
        type: 'TAB_RESULT_UPDATED',
        result,
      });
    }
    return result;
  }

  function scanAndPersist(options) {
    const result = parser.extractFromDocument(document, window.location.href);
    return persistResult(result, options);
  }

  function scheduleScan() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      void scanAndPersist();
    }, 250);
  }

  // Initial scan on document_idle
  void scanAndPersist();

  // Observe dynamically rendered SPA content (Next.js verification modal/panel)
  if (document.body) {
    const observer = new MutationObserver(() => {
      scheduleScan();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  // Clear this tab's state if the page unloads/navigates away
  window.addEventListener('pagehide', () => {
    if (lastFingerprint !== null) {
      lastFingerprint = null;
      void sendRuntimeMessage({ type: 'TAB_RESULT_CLEARED' });
    }
  });

  // Respond to manual rescan or cache-reset requests from extension popup
  extApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'EXTRACT_NOW') {
      void scanAndPersist({ forceSync: true }).then((saved) =>
        sendResponse({ ok: true, result: saved }),
      );
      return true;
    }
    if (message?.type === 'RESET_LOCAL_CACHE') {
      lastFingerprint = null;
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
})();
