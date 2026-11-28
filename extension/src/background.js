(function initSmartBillBackground() {
  'use strict';

  const extApi = globalThis.browser ?? globalThis.chrome;
  if (!extApi?.runtime?.onMessage) return;

  const TAB_KEY_PREFIX = 'tabResult:';
  const tabKey = (tabId) => `${TAB_KEY_PREFIX}${tabId}`;

  async function setBadge(tabId, text) {
    if (!extApi.action || tabId == null) return;
    try {
      await extApi.action.setBadgeText({ text, tabId });
      if (text) {
        await extApi.action.setBadgeBackgroundColor({ color: '#1b523d', tabId });
      }
    } catch {
      // Tab may already be closed
    }
  }

  async function saveTabState(tabId, result) {
    if (tabId == null || !result) return;
    await extApi.storage.local.set({ [tabKey(tabId)]: result });
    await setBadge(tabId, 'OK');
  }

  async function clearTabState(tabId) {
    if (tabId == null) return;
    await extApi.storage.local.remove(tabKey(tabId));
    await setBadge(tabId, '');
  }

  async function pruneOrphanedResults() {
    try {
      const [allStored, openTabs] = await Promise.all([
        extApi.storage.local.get(null),
        extApi.tabs?.query ? extApi.tabs.query({}) : Promise.resolve([]),
      ]);
      const openIds = new Set(
        (openTabs || []).map((t) => t?.id).filter((id) => id != null),
      );
      const keysToRemove = [];
      for (const key of Object.keys(allStored || {})) {
        if (key === 'lastResult') {
          keysToRemove.push(key);
          continue;
        }
        if (key.startsWith(TAB_KEY_PREFIX)) {
          const id = Number(key.slice(TAB_KEY_PREFIX.length));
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

    if (message?.type === 'TAB_RESULT_UPDATED' && senderTabId != null) {
      void saveTabState(senderTabId, message.result).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message?.type === 'TAB_RESULT_CLEARED' && senderTabId != null) {
      void clearTabState(senderTabId).then(() => sendResponse({ ok: true }));
      return true;
    }

    if (message?.type === 'CLEAR_TAB_RESULT' && message.tabId != null) {
      void clearTabState(message.tabId).then(() => sendResponse({ ok: true }));
      return true;
    }

    return false;
  });

  if (extApi.tabs?.onRemoved) {
    extApi.tabs.onRemoved.addListener((tabId) => {
      void clearTabState(tabId);
    });
  }

  if (extApi.tabs?.onUpdated) {
    extApi.tabs.onUpdated.addListener((tabId, changeInfo) => {
      if (changeInfo?.status === 'loading') {
        void clearTabState(tabId);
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
