(function initSmartBillPopup() {
  'use strict';

  const extApi = globalThis.browser ?? globalThis.chrome;
  const emptyState = document.getElementById('empty-state');
  const resultView = document.getElementById('result-view');
  const connectorBanner = document.getElementById('connector-banner');
  const connectorPill = document.getElementById('connector-pill');
  const connectorMessage = document.getElementById('connector-message');
  const actionStatus = document.getElementById('action-status');
  const rescanBtn = document.getElementById('rescan-btn');
  const exportBtn = document.getElementById('export-btn');
  const copyBtn = document.getElementById('copy-btn');
  const clearBtn = document.getElementById('clear-btn');

  const tabKey = (tabId) => `tabResult:${tabId}`;
  const sessionKey = (tabId) => `tabSession:${tabId}`;
  const transferKey = (tabId) => `tabTransfer:${tabId}`;

  let currentResult = null;
  let activeTabId = null;

  function renderConnectorBanner(session, transfer) {
    if (!connectorBanner) return;
    if (!session && !transfer) {
      connectorBanner.classList.add('hidden');
      return;
    }
    connectorBanner.classList.remove('hidden');
    if (transfer?.state === 'synced') {
      connectorPill.textContent = 'Đã đồng bộ';
      connectorMessage.textContent = transfer.message || 'Đã gửi về SmartBill.';
    } else if (transfer?.state === 'error') {
      connectorPill.textContent = 'Lỗi đồng bộ';
      connectorMessage.textContent = transfer.message || 'Không gửi được về SmartBill.';
    } else if (transfer?.state === 'sending') {
      connectorPill.textContent = 'Đang gửi';
      connectorMessage.textContent = transfer.message || 'Đang đồng bộ về SmartBill...';
    } else {
      const id = session?.expectedIdentity;
      const label = id ? `${id.sellerTaxCode || ''} · ${id.symbol || ''} · ${id.number || ''}` : '';
      connectorPill.textContent = 'Chờ kiểm tra';
      connectorMessage.textContent =
        transfer?.message || `Đang gắn với hồ sơ SmartBill ${label}`.trim();
    }
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text || '—';
  }

  function formatSignatureSummary(sig) {
    if (!sig?.available) return 'Không hiển thị thông tin chữ ký số trên trang kết quả.';
    const parts = [];
    if (sig.seller) {
      parts.push(
        `Người bán: ${sig.seller.subject || '—'} (${sig.seller.statusMessage || 'Chưa rõ trạng thái'})`,
      );
    }
    if (sig.crlStatusText) parts.push(`Chứng thư: ${sig.crlStatusText}`);
    if (sig.buyer) {
      parts.push(
        `Người mua: ${sig.buyer.subject || '—'} (${sig.buyer.statusMessage || 'Chưa rõ trạng thái'})`,
      );
    }
    return parts.join(' | ');
  }

  function renderResult(result) {
    currentResult = result || null;
    actionStatus.textContent = '';

    if (!currentResult) {
      emptyState.classList.remove('hidden');
      resultView.classList.add('hidden');
      return;
    }

    emptyState.classList.add('hidden');
    resultView.classList.remove('hidden');

    const { page, portalReturned, xmlSupplied, warnings } = currentResult;
    setText(
      'captured-at',
      currentResult.capturedAt
        ? `Đọc lúc ${new Date(currentResult.capturedAt).toLocaleString('vi-VN')}`
        : '',
    );
    setText('portal-timestamp', page?.verificationTimestampText);
    setText('portal-ttcm', currentResult.failure?.message || portalReturned?.issuanceAndCodeStatus);
    setText(
      'portal-dates',
      `Lập: ${portalReturned?.issueDateText || '—'} · Ký: ${portalReturned?.signDateText || '—'}`,
    );

    const seller = portalReturned?.sellerTaxpayer;
    setText(
      'portal-seller',
      seller ? `${seller.taxCode || '—'} · ${seller.activityStatus || '—'}` : '—',
    );
    setText(
      'portal-seller-meta',
      seller ? [seller.name, seller.address].filter(Boolean).join(' — ') : '—',
    );

    const buyer = portalReturned?.buyerTaxpayer;
    setText(
      'portal-buyer',
      buyer?.present
        ? `${buyer.taxCode || '—'} · ${buyer.activityStatus || '—'} (${buyer.name || '—'})`
        : buyer?.statusMessage || 'Không có thông tin người mua',
    );

    setText('portal-signatures', formatSignatureSummary(portalReturned?.digitalSignatures));

    setText('xml-seller-mst', xmlSupplied?.sellerTaxCode);
    setText(
      'xml-identity',
      [xmlSupplied?.invoiceTemplateName, xmlSupplied?.invoiceSymbol, xmlSupplied?.invoiceNumber]
        .filter(Boolean)
        .join(' · '),
    );
    setText('xml-total', xmlSupplied?.totalAmountText);

    const warningsList = document.getElementById('warnings-list');
    warningsList.textContent = '';
    for (const warning of warnings || []) {
      const li = document.createElement('li');
      li.textContent = warning;
      warningsList.appendChild(li);
    }
  }

  async function resolveActiveTabId() {
    const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
    activeTabId = tabs?.[0]?.id ?? null;
    return activeTabId;
  }

  async function loadTabScopedResult(tabId, { showStatus = false } = {}) {
    if (tabId == null) {
      renderConnectorBanner(null, null);
      renderResult(null);
      return;
    }

    const sKey = sessionKey(tabId);
    const tKey = transferKey(tabId);
    const sessionData = await extApi.storage.local.get([sKey, tKey]);
    renderConnectorBanner(sessionData?.[sKey] || null, sessionData?.[tKey] || null);

    // Prefer live extraction from this exact active tab so stale/other-tab results can never leak
    try {
      const res = await extApi.tabs.sendMessage(tabId, { type: 'EXTRACT_NOW' });
      if (res?.ok) {
        renderResult(res.result);
        if (showStatus) {
          actionStatus.textContent = res.result
            ? 'Đã cập nhật kết quả từ trang hiện tại.'
            : 'Trang hiện tại chưa hiển thị kết quả kiểm tra XML.';
        }
        return;
      }
    } catch {
      // Active tab does not host the content script (e.g. non-portal tab); read only this tabId's key
    }

    const key = tabKey(tabId);
    const data = await extApi.storage.local.get(key);
    renderResult(data?.[key] || null);
    if (showStatus && !data?.[key]) {
      actionStatus.textContent = 'Tab hiện tại không phải trang kết quả của cổng thuế.';
    }
  }

  async function initPopup() {
    const tabId = await resolveActiveTabId();
    await loadTabScopedResult(tabId, { showStatus: false });
  }

  async function rescanActiveTab() {
    actionStatus.textContent = '';
    const tabId = await resolveActiveTabId();
    await loadTabScopedResult(tabId, { showStatus: true });
  }

  function exportJson() {
    if (!currentResult) return;
    const sym = (currentResult.xmlSupplied?.invoiceSymbol || 'xml').replace(/[^a-zA-Z0-9_-]/g, '');
    const num = (currentResult.xmlSupplied?.invoiceNumber || 'result').replace(
      /[^a-zA-Z0-9_-]/g,
      '',
    );
    const filename = `smartbill-xml-check-${sym}-${num}.json`;
    const blob = new Blob([JSON.stringify(currentResult, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    actionStatus.textContent = `Đã xuất tệp ${filename}`;
  }

  async function copyJson() {
    if (!currentResult) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(currentResult, null, 2));
      actionStatus.textContent = 'Đã sao chép JSON vào clipboard.';
    } catch {
      actionStatus.textContent = 'Không thể sao chép vào clipboard; hãy dùng nút Xuất JSON.';
    }
  }

  async function clearStored() {
    const tabId = activeTabId ?? (await resolveActiveTabId());
    if (tabId != null) {
      await extApi.storage.local.remove(tabKey(tabId));
      try {
        await extApi.runtime.sendMessage({ type: 'CLEAR_TAB_RESULT', tabId });
      } catch {
        // Ignore if background is idle
      }
      try {
        await extApi.tabs.sendMessage(tabId, { type: 'RESET_LOCAL_CACHE' });
      } catch {
        // Active tab may not host content script
      }
    }
    renderResult(null);
  }

  rescanBtn.addEventListener('click', () => void rescanActiveTab());
  exportBtn.addEventListener('click', exportJson);
  copyBtn.addEventListener('click', () => void copyJson());
  clearBtn.addEventListener('click', () => void clearStored());

  void initPopup();
})();
