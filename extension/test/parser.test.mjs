import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { chromium } from '@playwright/test';

const parserSource = readFileSync(new URL('../src/parser.js', import.meta.url), 'utf8');
const backgroundSource = readFileSync(new URL('../src/background.js', import.meta.url), 'utf8');
const contentSource = readFileSync(new URL('../src/content.js', import.meta.url), 'utf8');
const popupHtml = readFileSync(new URL('../src/popup.html', import.meta.url), 'utf8')
  .replace('<link rel="stylesheet" href="popup.css" />', '')
  .replace('<script src="popup.js"></script>', '');
const popupJs = readFileSync(new URL('../src/popup.js', import.meta.url), 'utf8');

const vmCtx = { globalThis: {} };
vmCtx.globalThis = vmCtx;
vm.runInNewContext(parserSource, vmCtx);
const parser = vmCtx.SmartBillParser;

const SIGNED_VAT_HTML = `
<!doctype html>
<html lang="vi">
<head><title>Tra cứu hóa đơn</title></head>
<body>
  <div class="main-page">
    <div class="heading-content">
      <div class="title-heading text-center">
        <h2 class="mb-1">KẾT QUẢ KIỂM TRA THÔNG TIN HÓA ĐƠN</h2>
        <b>Tại thời điểm ngày 29/11/2026 00:45:10</b>
      </div>
    </div>
    <div class="content">
      <div class="text-center"><h4 class="mb-2">THÔNG TIN HÓA ĐƠN</h4></div>
      <div class="grid">
        <div class="col-6 bordered">
          <p>- Mã số thuế người bán: 6001621201</p>
          <p>- Tổng tiền thanh toán: 4.248.986.000</p>
          <p>- Số hóa đơn: 28</p>
          <p>- Ký hiệu hóa đơn: C26THH</p>
        </div>
        <div class="col-6 bordered">
          <p>- Mẫu hóa đơn: Hóa đơn giá trị gia tăng</p>
          <p>- Ngày lập: 06/08/2026</p>
          <p>- Ngày ký: 06/08/2026</p>
        </div>
      </div>
      <div class="text-center"><h4 class="mb-2">THÔNG TIN CHỮ KÝ SỐ TRÊN HÓA ĐƠN</h4></div>
      <b>Chữ ký số người bán:</b>
      <p>- Ký bởi: CÔNG TY MẪU A</p>
      <p>- Nhà cung cấp: VNPT-CA</p>
      <p>- Hiệu lực: từ 01/01/2025 đến 01/01/2028</p>
      <p>- Serial number: 540100AABBCC</p>
      <p><span style="color: green">- Thông tin chữ ký số hợp lệ.</span></p>
      <span style="color: green">- Chứng thư số hợp lệ tại thời điểm ký.</span>
      <b>Chữ ký số người mua:</b>
      <p>- Ký bởi: CÔNG TY MẪU B</p>
      <p>- Nhà cung cấp: VIETTEL-CA</p>
      <p>- Hiệu lực: từ 02/02/2025 đến 02/02/2027</p>
      <p>- Serial number: 660200DDEEFF</p>
      <p><span style="color: green">- Thông tin chữ ký số hợp lệ.</span></p>
      <div class="text-center"><h4 class="mb-2">TÌNH TRẠNG CẤP MÃ VÀ LỊCH SỬ HÓA ĐƠN</h4></div>
      <p>- Hóa đơn đã được cấp mã của cơ quan thuế.</p>
      <div class="text-center">
        <h4 class="mb-0">TÌNH TRẠNG HOẠT ĐỘNG CỦA MST NGƯỜI BÁN, NGƯỜI MUA</h4>
        <i>(Thông tin dùng để đối chiếu từ dữ liệu của cơ quan thuế)</i>
      </div>
      <b>Người bán:</b>
      <p>- Mã số thuế: 6001621201     Trạng thái: <span>NNT đang hoạt động</span></p>
      <p>- Tên đơn vị: CÔNG TY MẪU A</p>
      <p>- Địa chỉ: Đường số 1, Tỉnh Đắk Lắk.</p>
      <b>Người mua:</b>
      <p>- Mã số thuế: 6001396732     Trạng thái: <span>NNT đang hoạt động</span></p>
      <p>- Tên đơn vị: CÔNG TY MẪU B</p>
      <p>- Địa chỉ: Đường số 2, TP HCM.</p>
    </div>
  </div>
</body>
</html>`;

const POS_UNSIGNED_HTML = `
<!doctype html>
<html lang="vi">
<head><title>Tra cứu hóa đơn</title></head>
<body>
  <div class="main-page">
    <div class="heading-content">
      <div class="title-heading text-center">
        <h2 class="mb-1">KẾT QUẢ KIỂM TRA THÔNG TIN HÓA ĐƠN</h2>
        <b>Tại thời điểm ngày 29/11/2026 00:46:00</b>
      </div>
    </div>
    <div class="content">
      <div class="text-center"><h4 class="mb-2">THÔNG TIN HÓA ĐƠN</h4></div>
      <div class="grid">
        <div class="col-6 bordered">
          <p>- Mã số thuế người bán: 068096003702</p>
          <p>- Tổng tiền thanh toán: 216.144</p>
          <p>- Số hóa đơn: 00004570</p>
          <p>- Ký hiệu hóa đơn: C26MYY</p>
        </div>
        <div class="col-6 bordered">
          <p>- Mẫu hóa đơn: Hóa đơn bán hàng</p>
          <p>- Ngày lập: 04/11/2026</p>
          <p>- Ngày ký: </p>
        </div>
      </div>
      <div class="text-center"><h4 class="mb-2">TÌNH TRẠNG CẤP MÃ VÀ LỊCH SỬ HÓA ĐƠN</h4></div>
      <p>- Hóa đơn khởi tạo từ máy tính tiền đã gửi dữ liệu đến cơ quan thuế.</p>
      <div class="text-center">
        <h4 class="mb-0">TÌNH TRẠNG HOẠT ĐỘNG CỦA MST NGƯỜI BÁN, NGƯỜI MUA</h4>
        <i>(Thông tin dùng để đối chiếu từ dữ liệu của cơ quan thuế)</i>
      </div>
      <b>Người bán:</b>
      <p>- Mã số thuế: 068096003702     Trạng thái: <span>NNT đang hoạt động</span></p>
      <p>- Tên đơn vị: HỘ KINH DOANH MẪU</p>
      <p>- Địa chỉ: Phường 1, Đà Lạt.</p>
      <b>Người mua:</b> Không có thông tin người mua
    </div>
  </div>
</body>
</html>`;

const POS_SECOND_HTML = POS_UNSIGNED_HTML.replace('068096003702', '0109998887')
  .replace('068096003702', '0109998887')
  .replace('216.144', '70.000')
  .replace('00004570', '00069670')
  .replace('C26MYY', 'C26MZZ')
  .replace('HỘ KINH DOANH MẪU', 'CỬA HÀNG BÁN LẺ B');

function createExtensionHarness({ fetchImpl } = {}) {
  const store = {};
  const badges = new Map();
  const bgMessageListeners = [];
  const tabRemovedListeners = [];
  const tabUpdatedListeners = [];
  const openTabs = []; // { id, windowId, active, contentMessageListeners }
  const sentTabMessages = [];
  const fetchCalls = [];
  let nextCreatedTabId = 500;

  const bgApi = {
    storage: {
      local: {
        async get(keys) {
          if (keys == null) return { ...store };
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) {
            if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = store[k];
          }
          return out;
        },
        async set(obj) {
          Object.assign(store, obj);
        },
        async remove(keys) {
          for (const k of Array.isArray(keys) ? keys : [keys]) {
            delete store[k];
          }
        },
      },
    },
    action: {
      async setBadgeText({ text, tabId }) {
        badges.set(tabId, text);
      },
      async setBadgeBackgroundColor() {},
    },
    tabs: {
      async query(filter = {}) {
        return openTabs
          .filter((t) => {
            if (filter.active != null && t.active !== filter.active) return false;
            if (filter.windowId != null && t.windowId !== filter.windowId) return false;
            return true;
          })
          .map(({ id, windowId, active }) => ({ id, windowId, active }));
      },
      async create({ url, active = true }) {
        const id = nextCreatedTabId++;
        openTabs.push({ id, windowId: 1, active, url });
        return { id, windowId: 1, active, url };
      },
      async sendMessage(tabId, msg) {
        sentTabMessages.push({ tabId, msg });
      },
      onRemoved: { addListener: (fn) => tabRemovedListeners.push(fn) },
      onUpdated: { addListener: (fn) => tabUpdatedListeners.push(fn) },
    },
    runtime: {
      onMessage: { addListener: (fn) => bgMessageListeners.push(fn) },
      onStartup: { addListener() {} },
    },
  };

  const mockFetch = async (url, init) => {
    fetchCalls.push({ url, init });
    if (fetchImpl) return fetchImpl(url, init);
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true };
      },
    };
  };

  const bgCtx = {
    globalThis: {},
    browser: bgApi,
    Promise,
    Set,
    Number,
    Object,
    Array,
    Date,
    JSON,
    fetch: mockFetch,
    URL,
  };
  bgCtx.globalThis = bgCtx;
  vm.runInNewContext(backgroundSource, bgCtx);

  async function dispatchToBackground(message, senderTabId) {
    return new Promise((resolve) => {
      let handled = false;
      for (const fn of bgMessageListeners) {
        const res = fn(message, senderTabId != null ? { tab: { id: senderTabId } } : {}, resolve);
        if (res === true) handled = true;
      }
      if (!handled) resolve(undefined);
    });
  }

  return {
    store,
    badges,
    openTabs,
    sentTabMessages,
    fetchCalls,
    dispatchToBackground,
    emitTabRemoved(tabId) {
      const idx = openTabs.findIndex((t) => t.id === tabId);
      if (idx >= 0) openTabs.splice(idx, 1);
      for (const fn of tabRemovedListeners) fn(tabId);
    },
    emitTabUrl(tabId, url) {
      for (const listener of tabUpdatedListeners) listener(tabId, { url });
    },
    emitTabLoading(tabId) {
      for (const fn of tabUpdatedListeners) fn(tabId, { status: 'loading' });
    },
    async attachContentPage(page, { tabId, windowId, active = true }) {
      const tabEntry = { id: tabId, windowId, active, page, listeners: [] };
      openTabs.push(tabEntry);

      await page.exposeFunction('__sendToBg', (msg) => dispatchToBackground(msg, tabId));
      await page.evaluate(() => {
        globalThis.__contentListeners = [];
        globalThis.browser = {
          runtime: {
            onMessage: { addListener: (fn) => globalThis.__contentListeners.push(fn) },
            sendMessage: (msg) => globalThis.__sendToBg(msg),
          },
        };
      });
      await page.addScriptTag({ content: parserSource });
      await page.addScriptTag({ content: contentSource });
      return tabEntry;
    },
    async openPopupForWindow(context, windowId) {
      const popupPage = await context.newPage();
      await popupPage.setContent(popupHtml);
      await popupPage.exposeFunction('__popupQueryActive', () =>
        openTabs
          .filter((t) => t.windowId === windowId && t.active)
          .map(({ id, windowId: wId, active }) => ({ id, windowId: wId, active })),
      );
      await popupPage.exposeFunction('__popupSendToTab', async (tabId, msg) => {
        const target = openTabs.find((t) => t.id === tabId);
        if (!target) throw new Error('Tab closed');
        return target.page.evaluate(
          (payload) =>
            new Promise((resolve) => {
              let asyncReply = false;
              for (const fn of globalThis.__contentListeners || []) {
                if (fn(payload, {}, resolve) === true) asyncReply = true;
              }
              if (!asyncReply) resolve(undefined);
            }),
          msg,
        );
      });
      await popupPage.exposeFunction('__popupStorageGet', (keys) => {
        const list = Array.isArray(keys) ? keys : [keys];
        const out = {};
        for (const k of list) {
          if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = store[k];
        }
        return out;
      });
      await popupPage.exposeFunction('__popupStorageRemove', (key) => {
        delete store[key];
      });
      await popupPage.exposeFunction('__popupSendRuntime', (msg) =>
        dispatchToBackground(msg, null),
      );

      await popupPage.evaluate(() => {
        globalThis.__exportedFiles = [];
        const origCreate = document.createElement.bind(document);
        document.createElement = (tag) => {
          const el = origCreate(tag);
          if (tag === 'a') {
            el.click = () => {
              globalThis.__exportedFiles.push({
                download: el.download,
                href: el.href,
              });
            };
          }
          return el;
        };
        const origCreateObjUrl = URL.createObjectURL.bind(URL);
        globalThis.__exportedBlobs = [];
        URL.createObjectURL = (blob) => {
          blob.text().then((txt) => globalThis.__exportedBlobs.push(txt));
          return origCreateObjUrl(blob);
        };
        globalThis.browser = {
          tabs: {
            query: () => globalThis.__popupQueryActive(),
            sendMessage: (tabId, msg) => globalThis.__popupSendToTab(tabId, msg),
          },
          storage: {
            local: {
              get: (key) => globalThis.__popupStorageGet(key),
              remove: (key) => globalThis.__popupStorageRemove(key),
            },
          },
          runtime: {
            sendMessage: (msg) => globalThis.__popupSendRuntime(msg),
          },
        };
      });
      await popupPage.addScriptTag({ content: popupJs });
      await popupPage.waitForTimeout(80);
      return popupPage;
    },
  };
}

test('manifest.json hợp lệ với Firefox MV3 và quyền tối thiểu', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'SmartBill Connector');
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.ok(manifest.browser_specific_settings?.gecko?.id);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://hoadondientu.gdt.gov.vn/*']);
});

test('DOM thật (Playwright): trích xuất hóa đơn GTGT có chữ ký và trang trống', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();

    await page.setContent('<html><body><h1>Cổng thông tin</h1></body></html>');
    await page.addScriptTag({ content: parserSource });
    assert.equal(
      await page.evaluate(() =>
        globalThis.SmartBillParser.extractFromDocument(
          document,
          'https://hoadondientu.gdt.gov.vn/',
        ),
      ),
      null,
    );

    await page.setContent(SIGNED_VAT_HTML);
    await page.addScriptTag({ content: parserSource });
    const signedRes = await page.evaluate(() =>
      globalThis.SmartBillParser.extractFromDocument(document, 'https://hoadondientu.gdt.gov.vn/'),
    );
    assert.equal(signedRes.page.verificationTimestampText, '29/11/2026 00:45:10');
    assert.equal(signedRes.xmlSupplied.verifiedByPortalResponse, false);
    assert.equal(signedRes.xmlSupplied.sellerTaxCode, '6001621201');
    assert.equal(signedRes.xmlSupplied.invoiceSymbol, 'C26THH');
    assert.equal(signedRes.portalDisplayed.verifiedByPortalResponse, false);
    assert.equal(signedRes.portalDisplayed.totalAmountText, '4.248.986.000');
    assert.equal(signedRes.portalReturned.verifiedByPortalResponse, true);
    assert.equal(signedRes.portalReturned.totalAmountText, null);
    assert.equal(signedRes.portalReturned.digitalSignatures.available, true);
    assert.equal(signedRes.portalReturned.digitalSignatures.crlValid, true);
  } finally {
    await browser.close();
  }
});

test('Cô lập kết quả giữa 2 tab và 2 cửa sổ, xuất JSON đúng tab, xóa kết quả cũ khi nạp XML mới và dọn khi đóng/điều hướng tab', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const harness = createExtensionHarness();

    // Window 1, Tab 101 (active): Hóa đơn GTGT chuẩn 1C26THH · 28
    const pageWin1Tab101 = await context.newPage();
    await pageWin1Tab101.setContent(
      '<!doctype html><html><body><div id="root"></div></body></html>',
    );
    await harness.attachContentPage(pageWin1Tab101, { tabId: 101, windowId: 1, active: true });
    await pageWin1Tab101.evaluate(
      (html) => {
        document.getElementById('root').innerHTML = html;
      },
      SIGNED_VAT_HTML.match(/<body>([\s\S]*)<\/body>/i)[1],
    );

    // Window 1, Tab 102 (background tab): Hóa đơn máy tính tiền C26MYY · 00004570
    const pageWin1Tab102 = await context.newPage();
    await pageWin1Tab102.setContent(
      '<!doctype html><html><body><div id="root"></div></body></html>',
    );
    await harness.attachContentPage(pageWin1Tab102, { tabId: 102, windowId: 1, active: false });
    await pageWin1Tab102.evaluate(
      (html) => {
        document.getElementById('root').innerHTML = html;
      },
      POS_UNSIGNED_HTML.match(/<body>([\s\S]*)<\/body>/i)[1],
    );

    // Window 2, Tab 201 (active in Window 2): Hóa đơn máy tính tiền khác C26MZZ · 00069670
    const pageWin2Tab201 = await context.newPage();
    await pageWin2Tab201.setContent(
      '<!doctype html><html><body><div id="root"></div></body></html>',
    );
    await harness.attachContentPage(pageWin2Tab201, { tabId: 201, windowId: 2, active: true });
    await pageWin2Tab201.evaluate(
      (html) => {
        document.getElementById('root').innerHTML = html;
      },
      POS_SECOND_HTML.match(/<body>([\s\S]*)<\/body>/i)[1],
    );

    // Chờ MutationObserver cập nhật cả 3 tab
    await pageWin2Tab201.waitForTimeout(450);

    // 1. Storage và badge độc lập theo từng tabId (không dùng key toàn cục lastResult)
    assert.equal(harness.store.lastResult, undefined);
    assert.equal(harness.store['tabResult:101'].xmlSupplied.invoiceNumber, '28');
    assert.equal(harness.store['tabResult:102'].xmlSupplied.invoiceNumber, '00004570');
    assert.equal(harness.store['tabResult:201'].xmlSupplied.invoiceNumber, '00069670');
    assert.equal(harness.badges.get(101), 'OK');
    assert.equal(harness.badges.get(102), 'OK');
    assert.equal(harness.badges.get(201), 'OK');

    // 2. Mở popup ở Window 1 -> hiển thị & xuất JSON hóa đơn của Tab 101 (không bị Window 2 ghi đè)
    const popupWin1 = await harness.openPopupForWindow(context, 1);
    assert.equal(
      await popupWin1.locator('#xml-identity').textContent(),
      'Hóa đơn giá trị gia tăng · C26THH · 28',
    );
    await popupWin1.locator('#export-btn').click();
    await popupWin1.waitForTimeout(50);
    const exportedWin1 = await popupWin1.evaluate(() => ({
      file: globalThis.__exportedFiles[0]?.download,
      json: JSON.parse(globalThis.__exportedBlobs[0]),
    }));
    assert.equal(exportedWin1.file, 'smartbill-xml-check-C26THH-28.json');
    assert.equal(exportedWin1.json.xmlSupplied.sellerTaxCode, '6001621201');
    assert.equal(exportedWin1.json.xmlSupplied.verifiedByPortalResponse, false);
    assert.equal(exportedWin1.json.portalReturned.verifiedByPortalResponse, true);

    // 3. Mở popup ở Window 2 -> hiển thị & xuất JSON hóa đơn của Tab 201
    const popupWin2 = await harness.openPopupForWindow(context, 2);
    assert.equal(
      await popupWin2.locator('#xml-identity').textContent(),
      'Hóa đơn bán hàng · C26MZZ · 00069670',
    );
    await popupWin2.locator('#export-btn').click();
    await popupWin2.waitForTimeout(50);
    const exportedWin2 = await popupWin2.evaluate(() => ({
      file: globalThis.__exportedFiles[0]?.download,
      json: JSON.parse(globalThis.__exportedBlobs[0]),
    }));
    assert.equal(exportedWin2.file, 'smartbill-xml-check-C26MZZ-00069670.json');
    assert.equal(exportedWin2.json.xmlSupplied.sellerTaxCode, '0109998887');

    // 4. Chuyển tab trong Window 1 sang Tab 102 -> popup Window 1 hiển thị Tab 102
    harness.openTabs.find((t) => t.id === 101).active = false;
    harness.openTabs.find((t) => t.id === 102).active = true;
    const popupWin1Tab2 = await harness.openPopupForWindow(context, 1);
    assert.equal(
      await popupWin1Tab2.locator('#xml-identity').textContent(),
      'Hóa đơn bán hàng · C26MYY · 00004570',
    );

    // 5. Chuyển sang Tab 103 trống (chưa kiểm tra XML) -> không fallback sang Tab 101/102/201
    const emptyTabPage = await context.newPage();
    await emptyTabPage.setContent('<html><body><p>Trang chủ</p></body></html>');
    harness.openTabs.find((t) => t.id === 102).active = false;
    await harness.attachContentPage(emptyTabPage, { tabId: 103, windowId: 1, active: true });
    const popupEmpty = await harness.openPopupForWindow(context, 1);
    assert.equal(
      await popupEmpty.locator('#result-view').evaluate((el) => el.classList.contains('hidden')),
      true,
    );
    assert.equal(
      await popupEmpty.locator('#empty-state').evaluate((el) => el.classList.contains('hidden')),
      false,
    );

    // 6. Hồi quy: nạp XML mới trong Tab 102 làm biến mất kết quả cũ -> chỉ xóa Tab 102, giữ nguyên Tab 101 & 201
    await pageWin1Tab102.evaluate(() => {
      document.getElementById('root').innerHTML = '<div>Đang chọn file XML mới...</div>';
    });
    await pageWin1Tab102.waitForTimeout(400);
    assert.equal(harness.store['tabResult:102'], undefined);
    assert.equal(harness.badges.get(102), '');
    assert.equal(harness.store['tabResult:101'].xmlSupplied.invoiceNumber, '28');
    assert.equal(harness.badges.get(101), 'OK');
    assert.equal(harness.store['tabResult:201'].xmlSupplied.invoiceNumber, '00069670');
    assert.equal(harness.badges.get(201), 'OK');

    // 7. Điều hướng và đóng tab -> tự dọn dữ liệu đúng tab
    harness.emitTabLoading(101);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.store['tabResult:101'], undefined);
    assert.equal(harness.badges.get(101), '');
    assert.equal(harness.store['tabResult:201'].xmlSupplied.invoiceNumber, '00069670');

    harness.emitTabRemoved(201);
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(harness.store['tabResult:201'], undefined);
  } finally {
    await browser.close();
  }
});

test('parser module exports extractFromDocument cleanly in Node', () => {
  assert.equal(typeof parser.extractFromDocument, 'function');
  assert.equal(typeof parser.findResultContainer, 'function');
});

test('background binds connector session strictly per portal tabId and clears single-use token after sync', async () => {
  const harness = createExtensionHarness();
  const started = await harness.dispatchToBackground(
    {
      type: 'START_CONNECTOR_SESSION',
      session: {
        sessionId: 'sess-1',
        invoiceId: 'inv-1',
        token: 'secret-token-123',
        portalUrl: 'https://hoadondientu.gdt.gov.vn/',
        appOrigin: 'http://localhost:5173',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        expectedIdentity: { sellerTaxCode: '6001621201', symbol: 'C26THH', number: '28' },
      },
    },
    10,
  );
  assert.equal(started.ok, true);
  assert.equal(started.tabId, 500);
  assert.equal(harness.badges.get(500), 'WAIT');
  assert.equal(harness.store['tabSession:500'].token, 'secret-token-123');

  // Initial loading state of portal tab keeps session alive while clearing only tabResult
  harness.emitTabLoading(500);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(harness.store['tabSession:500'].token, 'secret-token-123');

  // Unbound tab 501 capturing a result does NOT submit or touch tab 500 session
  await harness.dispatchToBackground(
    {
      type: 'TAB_RESULT_UPDATED',
      result: { fingerprint: 'other', xmlSupplied: { invoiceNumber: '99' } },
    },
    501,
  );
  assert.equal(harness.fetchCalls.length, 0);

  // Bound tab 500 capturing result auto-POSTs once, clears token, notifies sourceTab 10
  const captured = {
    fingerprint: 'fp-500',
    xmlSupplied: { sellerTaxCode: '6001621201', invoiceSymbol: 'C26THH', invoiceNumber: '28' },
  };
  await harness.dispatchToBackground({ type: 'TAB_RESULT_UPDATED', result: captured }, 500);
  assert.equal(harness.fetchCalls.length, 1);
  assert.equal(harness.fetchCalls[0].url, 'http://localhost:5173/api/connector/submissions');
  assert.equal(JSON.parse(harness.fetchCalls[0].init.body).token, 'secret-token-123');
  assert.equal(harness.store['tabSession:500'], undefined);
  assert.equal(harness.store['tabTransfer:500'].state, 'synced');
  assert.equal(harness.badges.get(500), 'SYNC');
  assert.ok(harness.sentTabMessages.some((m) => m.tabId === 10 && m.msg.status.state === 'synced'));
});

test('background prevents overlapping in-flight POSTs and unwraps Express error envelope cleanly', async () => {
  let resolveSlowFetch;
  const slowHarness = createExtensionHarness({
    fetchImpl: () =>
      new Promise((resolve) => {
        resolveSlowFetch = resolve;
      }),
  });
  await slowHarness.dispatchToBackground(
    {
      type: 'START_CONNECTOR_SESSION',
      session: {
        sessionId: 'sess-concurrent',
        invoiceId: 'inv-c',
        token: 'tok-c',
        portalUrl: 'https://hoadondientu.gdt.gov.vn/',
        appOrigin: 'http://localhost:5173',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    },
    10,
  );
  const p1 = slowHarness.dispatchToBackground(
    { type: 'TAB_RESULT_UPDATED', result: { fingerprint: 'fp-1' } },
    500,
  );
  // Wait a microtask so fetch starts before second rapid update arrives
  await new Promise((r) => setTimeout(r, 15));
  const p2 = slowHarness.dispatchToBackground(
    { type: 'TAB_RESULT_UPDATED', result: { fingerprint: 'fp-2' } },
    500,
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(slowHarness.fetchCalls.length, 1);

  resolveSlowFetch({
    ok: false,
    status: 409,
    async json() {
      return {
        error: {
          code: 'CONNECTOR_REPLAY_DETECTED',
          message: 'Kết quả kiểm tra Cổng thuế này đã được ghi nhận trước đó.',
        },
      };
    },
  });
  await Promise.all([p1, p2]);
  assert.equal(slowHarness.fetchCalls.length, 1);
  assert.equal(slowHarness.store['tabSession:500'], undefined);
  assert.equal(slowHarness.store['tabTransfer:500'].state, 'error');
  assert.equal(slowHarness.store['tabTransfer:500'].code, 'CONNECTOR_REPLAY_DETECTED');
  assert.equal(
    slowHarness.store['tabTransfer:500'].message,
    'Kết quả kiểm tra Cổng thuế này đã được ghi nhận trước đó.',
  );
});

test('portal notifications distinguish invoice not found, CAPTCHA, network and unavailable results', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    for (const [message, code] of [
      ['Không tồn tại hóa đơn', 'NOT_FOUND'],
      ['Mã CAPTCHA không hợp lệ', 'CAPTCHA_REJECTED'],
      ['Lỗi kết nối mạng', 'NETWORK_ERROR'],
      ['Không có kết quả', 'UNAVAILABLE'],
    ]) {
      await page.setContent(`<div role="alert">${message}</div>`);
      await page.addScriptTag({ content: parserSource });
      const result = await page.evaluate(() =>
        SmartBillParser.extractFromDocument(document, 'https://hoadondientu.gdt.gov.vn/'),
      );
      assert.equal(result.failure.code, code);
      assert.equal(result.portalReturned, undefined);
    }
    // Ant Design toast markup has no role=alert on the notice itself.
    await page.setContent(
      '<div class="ant-notification-notice"><div class="ant-notification-notice-message">Không tồn tại hóa đơn</div></div>',
    );
    await page.addScriptTag({ content: parserSource });
    const toast = await page.evaluate(() =>
      SmartBillParser.extractFromDocument(document, 'https://hoadondientu.gdt.gov.vn/'),
    );
    assert.equal(toast.failure.code, 'NOT_FOUND');
    assert.equal(toast.failure.message, 'Không tồn tại hóa đơn');
    assert.equal(toast.portalReturned, undefined);
    await page.setContent('<div role="alert" hidden>Không tồn tại hóa đơn</div>');
    await page.addScriptTag({ content: parserSource });
    assert.equal(await page.evaluate(() => SmartBillParser.extractFromDocument(document)), null);
  } finally {
    await browser.close();
  }
});

test('Connector network transfer failure preserves only its own bound session for retry', async () => {
  const harness = createExtensionHarness({
    fetchImpl: async () => {
      throw new Error('network down');
    },
  });
  await harness.dispatchToBackground(
    {
      type: 'START_CONNECTOR_SESSION',
      session: {
        sessionId: 'failure-session',
        invoiceId: 'invoice',
        token: 'test-token',
        portalUrl: 'https://hoadondientu.gdt.gov.vn/',
        appOrigin: 'http://localhost:5173',
        xmlSha256: 'synthetic-hash',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      },
    },
    10,
  );
  await harness.dispatchToBackground(
    { type: 'TAB_RESULT_UPDATED', result: { failure: { code: 'NOT_FOUND' } } },
    500,
  );
  assert.equal(harness.store['tabTransfer:500'].code, 'NETWORK_ERROR');
  assert.equal(harness.store['tabSession:500'].sessionId, 'failure-session');
  assert.equal(harness.store['tabSession:501'], undefined);
});

test('navigation to a portal lookalike origin expires only that tab session', async () => {
  const harness = createExtensionHarness();
  const result = await harness.dispatchToBackground(
    {
      type: 'START_CONNECTOR_SESSION',
      session: {
        sessionId: 'navigation-session',
        token: 'test-token',
        portalUrl: 'https://hoadondientu.gdt.gov.vn/',
      },
    },
    10,
  );
  harness.emitTabUrl(result.tabId, 'https://hoadondientu.gdt.gov.vn/tra-cuu');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(harness.store[`tabSession:${result.tabId}`]);
  harness.emitTabUrl(result.tabId, 'https://hoadondientu.gdt.gov.vn.example.invalid/');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(harness.store[`tabSession:${result.tabId}`], undefined);
});
