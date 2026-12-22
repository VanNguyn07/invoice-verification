(function initSmartBillParser(globalScope) {
  'use strict';

  const RESULT_HEADING = 'KẾT QUẢ KIỂM TRA THÔNG TIN HÓA ĐƠN';

  function cleanText(text) {
    return String(text || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripLeadingBullet(text) {
    return cleanText(text)
      .replace(/^[-•]\s*/, '')
      .trim();
  }

  function fold(text) {
    return cleanText(text)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  }

  function valueAfterColon(text) {
    const cleaned = stripLeadingBullet(text);
    const idx = cleaned.indexOf(':');
    return idx >= 0 ? cleaned.slice(idx + 1).trim() : '';
  }

  function findResultContainer(doc) {
    if (!doc) return null;
    const headings = Array.from(doc.querySelectorAll('h1, h2, h3, h4'));
    const targetHeading = headings.find((el) =>
      fold(el.textContent).includes(fold(RESULT_HEADING)),
    );
    if (!targetHeading) return null;

    const mainPage = targetHeading.closest('.main-page');
    if (mainPage) return mainPage;

    let node = targetHeading.parentElement;
    while (node && node !== doc.body) {
      const txt = fold(node.textContent);
      if (
        txt.includes('thong tin hoa don') &&
        (txt.includes('tinh trang cap ma') || txt.includes('tinh trang hoat dong cua mst'))
      ) {
        return node;
      }
      node = node.parentElement;
    }
    return targetHeading.parentElement || null;
  }

  function collectSections(container) {
    const headingEls = Array.from(container.querySelectorAll('h4'));
    const sections = new Map();

    for (let i = 0; i < headingEls.length; i++) {
      const h4 = headingEls[i];
      const titleKey = fold(h4.textContent);
      const sectionRoot = h4.closest('div.text-center') || h4;
      const nextRoot =
        i + 1 < headingEls.length
          ? headingEls[i + 1].closest('div.text-center') || headingEls[i + 1]
          : null;

      const nodes = [];
      let cursor = sectionRoot.nextElementSibling;
      while (cursor && cursor !== nextRoot) {
        nodes.push(cursor);
        cursor = cursor.nextElementSibling;
      }
      sections.set(titleKey, nodes);
    }
    return sections;
  }

  function getSectionNodes(sections, partialFoldTitle) {
    for (const [key, nodes] of sections.entries()) {
      if (key.includes(partialFoldTitle)) return nodes;
    }
    return [];
  }

  function parseInvoiceGrid(nodes) {
    const out = {
      sellerTaxCode: null,
      totalAmountText: null,
      invoiceNumber: null,
      invoiceSymbol: null,
      invoiceTemplateName: null,
      issueDateText: null,
      signDateText: null,
    };

    const paragraphs = nodes.flatMap((n) =>
      n.tagName === 'P' ? [n] : Array.from(n.querySelectorAll('p')),
    );

    for (const p of paragraphs) {
      const txt = stripLeadingBullet(p.textContent);
      const f = fold(txt);
      if (f.startsWith('ma so thue nguoi ban:')) out.sellerTaxCode = valueAfterColon(txt) || null;
      else if (f.startsWith('tong tien thanh toan:') || f.startsWith('tong cong tien thanh toan:'))
        out.totalAmountText = valueAfterColon(txt) || null;
      else if (f.startsWith('so hoa don:')) out.invoiceNumber = valueAfterColon(txt) || null;
      else if (f.startsWith('ky hieu hoa don:')) out.invoiceSymbol = valueAfterColon(txt) || null;
      else if (f.startsWith('mau hoa don:') || f.startsWith('ky hieu mau so hoa don:'))
        out.invoiceTemplateName = valueAfterColon(txt) || null;
      else if (f.startsWith('ngay lap:') || f.startsWith('ngay lap hoa don:'))
        out.issueDateText = valueAfterColon(txt) || null;
      else if (f.startsWith('ngay ky:') || f.startsWith('ngay ky hoa don:'))
        out.signDateText = valueAfterColon(txt) || null;
    }

    return out;
  }

  function parseSignatureBlocks(nodes) {
    const result = {
      available: false,
      seller: null,
      buyer: null,
      crlStatusText: null,
      crlValid: null,
    };
    if (!nodes.length) return result;

    let currentRole = null;
    let current = null;

    const flushRole = () => {
      if (currentRole && current) {
        result[currentRole] = current;
        result.available = true;
      }
    };

    for (const el of nodes) {
      const tag = el.tagName;
      const text = stripLeadingBullet(el.textContent);
      const f = fold(text);

      if (tag === 'B' || el.querySelector('b')) {
        const bText = fold(el.tagName === 'B' ? el.textContent : el.querySelector('b').textContent);
        if (bText.includes('chu ky so nguoi ban')) {
          flushRole();
          currentRole = 'seller';
          current = {
            subject: null,
            issuer: null,
            validFromText: null,
            validToText: null,
            validityText: null,
            serialNumber: null,
            statusMessage: null,
            statusValid: null,
          };
          continue;
        }
        if (bText.includes('chu ky so nguoi mua')) {
          flushRole();
          currentRole = 'buyer';
          current = {
            subject: null,
            issuer: null,
            validFromText: null,
            validToText: null,
            validityText: null,
            serialNumber: null,
            statusMessage: null,
            statusValid: null,
          };
          continue;
        }
      }

      if (!current) continue;

      if (f.startsWith('ky boi:')) {
        current.subject = valueAfterColon(text) || null;
      } else if (f.startsWith('nha cung cap:')) {
        current.issuer = valueAfterColon(text) || null;
      } else if (f.startsWith('hieu luc:')) {
        const val = valueAfterColon(text);
        current.validityText = val || null;
        const m =
          val.match(/^tu\s+(.+?)\s+den\s+(.+)$/i) || fold(val).match(/^tu\s+(.+?)\s+den\s+(.+)$/i);
        if (m) {
          const splitDen = val.split(/\s+đến\s+/i);
          if (splitDen.length === 2) {
            current.validFromText = splitDen[0].replace(/^từ\s+/i, '').trim() || null;
            current.validToText = splitDen[1].trim() || null;
          }
        }
      } else if (f.startsWith('serial number:')) {
        current.serialNumber = valueAfterColon(text) || null;
      } else if (tag === 'SPAN' && currentRole === 'seller') {
        result.crlStatusText = text || null;
        const color = String(el.style?.color || el.getAttribute?.('style') || '').toLowerCase();
        result.crlValid = color.includes('green') ? true : color.includes('red') ? false : null;
      } else if (tag === 'P') {
        const span = el.querySelector('span');
        if (span || f.includes('chu ky so') || f.includes('chung thu')) {
          current.statusMessage = text || null;
          const color = String(
            span?.style?.color || span?.getAttribute?.('style') || '',
          ).toLowerCase();
          if (color.includes('green')) current.statusValid = true;
          else if (color.includes('red')) current.statusValid = false;
          else if (f.includes('hop le')) current.statusValid = true;
        }
      }
    }

    flushRole();
    return result;
  }

  function parseTaxpayerRecord(paragraphs) {
    const record = {
      taxCode: null,
      activityStatus: null,
      name: null,
      address: null,
    };

    for (const raw of paragraphs) {
      const txt = stripLeadingBullet(raw);
      const f = fold(txt);
      if (f.startsWith('ma so thue:')) {
        const body = valueAfterColon(txt);
        const statusSplit = body.match(/^(.+?)\s+Trạng thái\s*:\s*(.+)$/i);
        if (statusSplit) {
          record.taxCode = cleanText(statusSplit[1]) || null;
          record.activityStatus = cleanText(statusSplit[2]) || null;
        } else {
          record.taxCode = body || null;
        }
      } else if (f.startsWith('ten don vi:')) {
        record.name = valueAfterColon(txt) || null;
      } else if (f.startsWith('dia chi:')) {
        record.address = valueAfterColon(txt).replace(/\.$/, '').trim() || null;
      }
    }

    return record;
  }

  function parseTaxpayerSections(nodes) {
    const sellerParas = [];
    const buyerParas = [];
    let buyerInlineStatus = null;
    let role = null;

    for (const el of nodes) {
      const txt = cleanText(el.textContent);
      const f = fold(txt);

      if (el.tagName === 'B') {
        if (f.startsWith('nguoi ban')) {
          role = 'seller';
          continue;
        }
        if (f.startsWith('nguoi mua')) {
          role = 'buyer';
          const after = txt.replace(/^Người mua\s*:\s*/i, '').trim();
          if (after) buyerInlineStatus = after;
          continue;
        }
      }

      if (el.nodeType === 3 && role === 'buyer' && txt) {
        buyerInlineStatus = buyerInlineStatus ? `${buyerInlineStatus} ${txt}` : txt;
        continue;
      }

      if (el.tagName === 'P') {
        if (role === 'seller') sellerParas.push(txt);
        else if (role === 'buyer') buyerParas.push(txt);
      }
    }

    const sellerTaxpayer = parseTaxpayerRecord(sellerParas);
    let buyerTaxpayer;

    if (buyerParas.length > 0) {
      const parsedBuyer = parseTaxpayerRecord(buyerParas);
      buyerTaxpayer = {
        present: true,
        statusMessage: null,
        ...parsedBuyer,
      };
    } else {
      buyerTaxpayer = {
        present: false,
        statusMessage: buyerInlineStatus || 'Không có thông tin người mua',
        taxCode: null,
        activityStatus: null,
        name: null,
        address: null,
      };
    }

    return { sellerTaxpayer, buyerTaxpayer };
  }

  function collectChildNodesForTaxpayers(nodes) {
    // Include text nodes following <b>Người mua:</b> when buyer is absent/unregistered
    if (!nodes.length) return [];
    const first = nodes[0];
    const parent = first.parentElement;
    if (!parent) return nodes;
    const all = [];
    let started = false;
    for (const child of Array.from(parent.childNodes)) {
      if (child === first) started = true;
      if (started) all.push(child);
    }
    return all;
  }

  function extractFromDocument(doc, pageUrl = '') {
    const notification = Array.from(
      doc.querySelectorAll(
        '[role="alert"], .ant-notification-notice, .ant-message-notice, .ant-modal-body, .p-toast-message, .p-message, .toast, .notification',
      ),
    )
      .filter(
        (node) =>
          !node.hidden &&
          node.getAttribute('aria-hidden') !== 'true' &&
          node.style.display !== 'none' &&
          node.getClientRects().length > 0,
      )
      .map((node) => cleanText(node.textContent))
      .filter(Boolean)
      .join(' ');
    const folded = fold(notification).toLowerCase();
    const failureCode = /khong ton tai hoa don|hoa don khong ton tai/.test(folded)
      ? 'NOT_FOUND'
      : /captcha|ma xac (?:nhan|thuc|minh)/.test(folded) &&
          /sai|khong (?:dung|hop le)|het han/.test(folded)
        ? 'CAPTCHA_REJECTED'
        : /network|failed to fetch|loi ket noi|mat ket noi|khong the ket noi/.test(folded)
          ? 'NETWORK_ERROR'
          : /khong co ket qua|dich vu.*khong kha dung|tam thoi.*gian doan/.test(folded)
            ? 'UNAVAILABLE'
            : null;
    if (failureCode)
      return {
        schemaVersion: '1.0',
        capturedAt: new Date().toISOString(),
        fingerprint: `${failureCode}|${notification}`,
        page: { url: pageUrl, title: doc.title },
        failure: { code: failureCode, message: notification.slice(0, 1000) },
      };
    const container = findResultContainer(doc);
    if (!container) return null;

    const headingBold = container.querySelector('.title-heading b, .heading-content b');
    const timestampText = cleanText(headingBold?.textContent || '');
    const verificationTimestampText = timestampText
      ? timestampText.replace(/^Tại thời điểm ngày\s+/i, '').trim()
      : null;

    const sections = collectSections(container);
    const invoiceInfoNodes = getSectionNodes(sections, 'thong tin hoa don');
    const signatureNodes = getSectionNodes(sections, 'thong tin chu ky so');
    const issuanceNodes = getSectionNodes(sections, 'tinh trang cap ma');
    const taxpayerNodes = collectChildNodesForTaxpayers(
      getSectionNodes(sections, 'tinh trang hoat dong cua mst'),
    );

    const grid = parseInvoiceGrid(invoiceInfoNodes);
    const issuanceLines = issuanceNodes
      .map((n) => stripLeadingBullet(n.textContent))
      .filter(Boolean);
    const issuanceAndCodeStatus = issuanceLines.join(' ').trim() || null;

    const digitalSignatures = parseSignatureBlocks(signatureNodes);
    const { sellerTaxpayer, buyerTaxpayer } = parseTaxpayerSections(taxpayerNodes);

    const warnings = [
      'Thông tin mã số thuế người bán, số hóa đơn, ký hiệu, mẫu hóa đơn và tổng tiền thanh toán trong mục xmlSupplied được trang cổng thuế hiển thị từ tệp XML người dùng tải lên, không phải dữ liệu xác nhận độc lập từ phản hồi validate-xml.',
      'Kết quả thu thập từ DOM trình duyệt phục vụ đối chiếu thử nghiệm; không thay thế việc kiểm tra tính hợp pháp giao dịch thực tế.',
    ];
    if (!digitalSignatures.available) {
      warnings.push(
        'Trang kết quả hiện tại không hiển thị khối thông tin chữ ký số (ví dụ hóa đơn khởi tạo từ máy tính tiền chưa kèm chữ ký số trong XML hoặc XML không có nút chữ ký).',
      );
    }

    const fingerprint = [
      grid.sellerTaxCode || '',
      grid.invoiceSymbol || '',
      grid.invoiceNumber || '',
      verificationTimestampText || '',
      issuanceAndCodeStatus || '',
      sellerTaxpayer.activityStatus || '',
    ].join('|');

    return {
      schemaVersion: '1.0',
      connector: {
        name: 'SmartBill Connector',
        version: '0.1.0',
        captureMethod: 'passive_dom_read',
      },
      capturedAt: new Date().toISOString(),
      fingerprint,
      page: {
        url: pageUrl || null,
        title: cleanText(doc.title || '') || null,
        resultHeading: RESULT_HEADING,
        verificationTimestampText,
      },
      xmlSupplied: {
        source: 'user_xml_echoed_by_portal_ui',
        verifiedByPortalResponse: false,
        sellerTaxCode: grid.sellerTaxCode,
        invoiceTemplateName: grid.invoiceTemplateName,
        invoiceSymbol: grid.invoiceSymbol,
        invoiceNumber: grid.invoiceNumber,
        totalAmountText: grid.totalAmountText,
      },
      portalDisplayed: {
        source: 'portal_result_page_displayed',
        verifiedByPortalResponse: false,
        sellerTaxCode: grid.sellerTaxCode,
        invoiceTemplateName: grid.invoiceTemplateName,
        invoiceSymbol: grid.invoiceSymbol,
        invoiceNumber: grid.invoiceNumber,
        totalAmountText: grid.totalAmountText,
        issueDateText: grid.issueDateText,
        signDateText: grid.signDateText,
      },
      portalReturned: {
        source: 'tax_portal_validate_xml_dom',
        verifiedByPortalResponse: true,
        totalAmountText: null,
        issueDateText: grid.issueDateText,
        signDateText: grid.signDateText,
        issuanceAndCodeStatus,
        sellerTaxpayer,
        buyerTaxpayer,
        digitalSignatures,
      },
      warnings,
    };
  }

  const api = {
    findResultContainer,
    extractFromDocument,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    globalScope.SmartBillParser = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
