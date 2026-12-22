import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
GlobalFonts.registerFromPath('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 'SmartBillFixture');
GlobalFonts.registerFromPath(
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  'SmartBillFixture',
);
import { fields } from '../../src/services/invoice-data.service.js';
import { buildSyntheticPdf } from './pdf-fixture-builder.js';

const base = () => Object.fromEntries(fields.map((field) => [field, null]));
export function createAiInvoiceFixtures() {
  const vat = {
    ...base(),
    invoiceType: 'vat',
    sellerTaxCode: '0109990001',
    sellerName: 'CÔNG TY MẪU SEN XANH',
    sellerAddress: '12 Phố Mẫu, Hà Nội',
    buyerTaxCode: '0109990002',
    buyerName: 'CÔNG TY MẪU BÌNH MINH',
    buyerAddress: '8 Đường Mẫu, Hà Nội',
    symbol: '1C26SYN',
    number: '00000123',
    date: '2026-10-15',
    paymentMethod: 'TM/CK',
    currency: 'VND',
    subtotal: '600000',
    taxRate: '10',
    taxAmount: '60000',
    total: '660000',
    items: [
      {
        description: 'Cà phê rang xay gói 500 g',
        unit: 'Kg',
        quantity: '2.5',
        unitPrice: '100000',
        amount: '250000',
        taxRate: '10',
        taxAmount: '25000',
      },
      {
        description: 'Trà xanh đặc sản',
        unit: 'Hộp',
        quantity: '4',
        unitPrice: '75000',
        amount: '300000',
        taxRate: '10',
        taxAmount: '30000',
      },
      {
        description: 'Vận chuyển nội thành',
        unit: 'Lần',
        quantity: '1',
        unitPrice: '50000',
        amount: '50000',
        taxRate: '10',
        taxAmount: '5000',
      },
    ],
  };
  const sales = {
    ...base(),
    invoiceType: 'pos_sales',
    sellerTaxCode: '0109990033',
    sellerName: 'CỬA HÀNG MẪU AN NHIÊN',
    sellerAddress: '25 Phố Mẫu, Đà Nẵng',
    buyerName: 'Khách lẻ',
    symbol: '2C26MTS',
    number: '00000456',
    date: '2026-10-16',
    paymentMethod: 'Tiền mặt',
    currency: 'VND',
    subtotal: '1100000',
    taxRate: 'KCT',
    taxAmount: '0',
    total: '1100000',
    items: [
      {
        description: 'Dịch vụ bảo trì thiết bị định kỳ',
        unit: 'Lần',
        quantity: '2',
        unitPrice: '500000',
        amount: '1000000',
        taxRate: 'KCT',
        taxAmount: '0',
      },
      {
        description: 'Phụ kiện thay thế',
        unit: 'Bộ',
        quantity: '1',
        unitPrice: '100000',
        amount: '100000',
        taxRate: 'KCT',
        taxAmount: '0',
      },
    ],
  };
  function render(data, layout = 'vat', unreadableTotal = false) {
    const canvas = createCanvas(1400, 1800),
      ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 1400, 1800);
    ctx.fillStyle = '#111';
    const text = (value, x, y, bold = false) => {
      ctx.font = `${bold ? 'bold ' : ''}28px SmartBillFixture`;
      ctx.fillText(value, x, y);
    };
    text('HÓA ĐƠN TỔNG HỢP KIỂM THỬ — DỮ LIỆU GIẢ', 50, 50);
    text(
      layout === 'sales'
        ? 'HÓA ĐƠN BÁN HÀNG (khởi tạo từ máy tính tiền)'
        : 'HÓA ĐƠN GIÁ TRỊ GIA TĂNG',
      50,
      105,
      true,
    );
    const left = layout === 'sales' ? 690 : 50;
    text(`Ký hiệu: ${data.symbol}`, left, 160);
    text(`Số hóa đơn: ${data.number}`, left, 205);
    text(`Ngày lập: ${data.date}`, left, 250);
    text(`Đơn vị bán hàng: ${data.sellerName}`, 50, 310, true);
    text(`Mã số thuế người bán: ${data.sellerTaxCode}`, 50, 355);
    text(`Địa chỉ người bán: ${data.sellerAddress}`, 50, 400);
    text(`Đơn vị mua hàng: ${data.buyerName}`, 50, 460);
    if (data.buyerTaxCode) text(`Mã số thuế người mua: ${data.buyerTaxCode}`, 50, 505);
    if (data.buyerAddress) text(`Địa chỉ người mua: ${data.buyerAddress}`, 50, 550);
    text(`Hình thức thanh toán: ${data.paymentMethod}`, 50, 610);
    text('Đơn vị tiền tệ: VND', 850, 610);
    const xs = [50, 110, 610, 710, 810, 980, 1140, 1240];
    [
      'STT',
      'Tên hàng hóa, dịch vụ',
      'ĐVT',
      'SL',
      'Đơn giá',
      'Thành tiền',
      'Thuế %',
      'Tiền thuế',
    ].forEach((v, i) => {
      ctx.font = 'bold 20px SmartBillFixture';
      ctx.fillText(v, xs[i], 680);
    });
    const wrap = (value) =>
      value.length > 24
        ? [value.split(' ').slice(0, 5).join(' '), value.split(' ').slice(5).join(' ')]
        : [value];
    data.items.forEach((item, index) => {
      const y = 750 + index * 100;
      text(String(index + 1), 50, y);
      wrap(item.description).forEach((line, n) => text(line, 110, y + n * 34));
      ['unit', 'quantity', 'unitPrice', 'amount', 'taxRate', 'taxAmount'].forEach((f, i) =>
        text(item[f] + (f === 'taxRate' && /^\d+$/.test(item[f]) ? '%' : ''), xs[i + 2], y),
      );
      ctx.beginPath();
      ctx.moveTo(45, y + 56);
      ctx.lineTo(1380, y + 56);
      ctx.strokeStyle = '#999';
      ctx.stroke();
    });
    text(`Cộng tiền hàng: ${data.subtotal}`, 710, 1180);
    text(`Thuế suất: ${data.taxRate}${/^\d+$/.test(data.taxRate) ? '%' : ''}`, 710, 1230);
    text(`Tiền thuế GTGT: ${data.taxAmount}`, 710, 1280);
    text(`Tổng thanh toán: ${unreadableTotal ? '' : data.total}`, 710, 1350, true);
    if (unreadableTotal) {
      ctx.fillStyle = '#333';
      ctx.fillRect(1020, 1318, 210, 38);
      ctx.fillStyle = '#111';
    }
    text('SYNTHETIC TEST FIXTURE — không phải hóa đơn thật', 50, 1580);
    return canvas;
  }
  const vatCanvas = render(vat),
    salesCanvas = render(sales, 'sales');
  const scanned = buildSyntheticPdf({
    jpegImage: {
      buffer: vatCanvas.toBuffer('image/jpeg'),
      width: 1400,
      height: 1800,
      x: 0,
      y: 0,
      drawWidth: 595,
      drawHeight: 842,
    },
  });
  return [
    {
      id: 'vat-png-wrapped-items',
      mime: 'image/png',
      bytes: vatCanvas.toBuffer('image/png'),
      expected: vat,
    },
    {
      id: 'sales-jpg-alternate-layout',
      mime: 'image/jpeg',
      bytes: salesCanvas.toBuffer('image/jpeg'),
      expected: sales,
    },
    { id: 'scanned-pdf-three-items', mime: 'application/pdf', bytes: scanned, expected: vat },
    {
      id: 'unreadable-total-png',
      mime: 'image/png',
      bytes: render(vat, 'vat', true).toBuffer('image/png'),
      expected: { ...vat, total: null },
    },
  ];
}
