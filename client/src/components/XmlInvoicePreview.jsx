function formatNumber(value) {
  if (value == null || value === '') return '—';
  const [whole, fraction] = String(value).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fraction ? grouped + ',' + fraction : grouped;
}

function Detail({ label, value }) {
  if (!value) return null;
  return (
    <div className="break-words">
      <dt className="inline font-semibold">{label}: </dt>
      <dd className="inline">{value}</dd>
    </div>
  );
}

function bankDetails(account, bank) {
  return [account, bank].filter(Boolean).join(' · ');
}

const columns = [
  'STT',
  'Tên hàng hóa, dịch vụ',
  'ĐVT',
  'Số lượng',
  'Đơn giá',
  'Thành tiền',
  'Thuế suất',
];

function SignatureBlock({ portalCheck, hasSupersededPortal }) {
  const portalReturned = portalCheck?.result?.portalReturned;
  const dsig = portalReturned?.digitalSignatures;

  if (!portalCheck) {
    return (
      <div className="col-span-2 mt-4 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2.5 text-center text-stone-600">
        <p className="font-sans text-xs font-medium text-stone-700">
          {hasSupersededPortal
            ? 'Tệp XML đã được thay thế — cần kiểm tra lại trên Cổng thuế.'
            : 'Chưa có kết quả chữ ký số từ Cổng thuế.'}
        </p>
      </div>
    );
  }

  if (!dsig?.available) {
    return (
      <div className="col-span-2 mt-4 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2.5 text-left">
        <p className="font-sans text-xs font-semibold text-stone-800">
          Cổng thuế không ghi nhận chữ ký số trên hóa đơn này
        </p>
        <p className="mt-1 font-sans text-[11px] text-stone-500">
          Trạng thái hiển thị theo phản hồi của Cổng thuế, không phải xác minh mật mã tệp XML.
        </p>
      </div>
    );
  }

  const sellerSig = dsig.seller || {};
  const buyerSig = dsig.buyer || null;
  const isInvalid = sellerSig.statusValid === false || dsig.crlValid === false;
  const statusText =
    sellerSig.statusMessage ||
    (sellerSig.statusValid === true ? 'Chữ ký số hợp lệ theo Cổng thuế' : 'Có thông tin chữ ký số');

  return (
    <div
      className={`col-span-2 mt-4 rounded-lg border px-3.5 py-2.5 text-left font-sans ${
        isInvalid
          ? 'border-red-300 bg-red-50/70 text-red-900'
          : 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold">{statusText}</span>
        {(portalReturned?.signDateText || portalReturned?.issueDateText) && (
          <span className="text-[11px] opacity-80">
            Ngày ký: {portalReturned.signDateText || portalReturned.issueDateText}
          </span>
        )}
      </div>
      {sellerSig.subject && (
        <p className="mt-1 text-xs">
          Người bán ký: <span className="font-medium">{sellerSig.subject}</span>
        </p>
      )}
      {buyerSig?.subject && (
        <p className="mt-0.5 text-xs">
          Người mua ký: <span className="font-medium">{buyerSig.subject}</span>
        </p>
      )}
      {dsig.crlStatusText && <p className="mt-0.5 text-[11px] opacity-90">{dsig.crlStatusText}</p>}
      <p className="mt-1 text-[11px] text-stone-600">
        Thông tin chữ ký số do Cổng thuế phản hồi (không phải xác minh mật mã độc lập đối với tệp XML).
      </p>
    </div>
  );
}

export default function XmlInvoicePreview({
  data,
  fields = {},
  extras = {},
  portalCheck = null,
  hasSupersededPortal = false,
  processing,
}) {
  if (!data) {
    return (
      <p className="px-6 py-14 text-center text-sm text-slate-600">
        {processing
          ? 'Bản xem sẽ hiển thị sau khi trích xuất XML.'
          : 'Chưa có dữ liệu trích xuất để hiển thị bản xem hóa đơn.'}
      </p>
    );
  }

  const currency = data.currency && data.currency !== 'VND' ? data.currency : '₫';
  const items = data.items || [];
  const totals = [
    ['Cộng tiền hàng', data.subtotal],
    ['Tiền thuế GTGT', data.taxAmount],
    ['Tổng tiền thanh toán', data.total],
  ];

  return (
    <div
      role="region"
      aria-label="Bản xem hóa đơn từ XML"
      tabIndex={0}
      className="p-3 sm:p-5 xl:max-h-[calc(100dvh-7rem)] xl:overflow-y-auto"
    >
      <article className="mx-auto max-w-3xl border border-stone-300 bg-white p-4 font-serif text-xs leading-relaxed text-stone-900 shadow-sm sm:p-6">
        <header className="border-b border-stone-400 pb-2">
          <p className="break-words text-sm font-bold uppercase">
            {data.sellerName || 'Người bán'}
          </p>
          <dl>
            <Detail label="Mã số thuế" value={data.sellerTaxCode} />
            <Detail label="Địa chỉ" value={data.sellerAddress} />
            <Detail label="Điện thoại" value={fields.sellerPhone} />
            <Detail
              label="Tài khoản"
              value={bankDetails(fields.sellerAccount, fields.sellerBank)}
            />
          </dl>
        </header>

        <div className="@container border-b border-stone-400 py-2">
          <div className="grid items-center gap-2 @min-[26rem]:grid-cols-[1fr_auto]">
            <div className="min-w-0 text-center">
              <h2 className="text-base font-bold uppercase sm:text-lg">
                {extras?.invoiceType === 'sales' ||
                extras?.invoiceType === 'pos_sales' ||
                String(fields.formNumber || '')[0] === '2'
                  ? 'Hóa đơn bán hàng'
                  : 'Hóa đơn giá trị gia tăng'}
              </h2>
              <p className="italic">(Bản thể hiện từ hóa đơn điện tử XML)</p>
              {data.date && (
                <p className="italic">Ngày {data.date.split('-').reverse().join('/')}</p>
              )}
            </div>
            <dl className="text-center @min-[26rem]:max-w-32 @min-[26rem]:text-left">
              <Detail label="Mẫu số" value={fields.formNumber} />
              <Detail label="Ký hiệu" value={data.symbol} />
              <Detail label="Số" value={data.number} />
            </dl>
          </div>
        </div>

        <dl className="py-2">
          <Detail label="Họ tên người mua hàng" value={fields.buyerContact} />
          <Detail label="Tên đơn vị" value={data.buyerName} />
          <Detail label="Mã số thuế" value={data.buyerTaxCode} />
          <Detail label="Địa chỉ" value={data.buyerAddress} />
          <div className="flex flex-wrap justify-between gap-x-3">
            <Detail label="Hình thức thanh toán" value={data.paymentMethod} />
            <Detail label="Tài khoản" value={bankDetails(fields.buyerAccount, fields.buyerBank)} />
          </div>
        </dl>

        <div
          role="region"
          aria-label="Bảng hàng hóa, dịch vụ và tổng tiền"
          tabIndex={0}
          className="overflow-x-auto border-r border-b border-stone-400"
        >
          <table className="w-full min-w-[25rem] border-collapse [&_td]:border-t [&_td]:border-l [&_td]:border-stone-400 [&_td]:px-1.5 [&_td]:py-1 [&_th]:border-t [&_th]:border-l [&_th]:border-stone-400 [&_th]:px-1.5 [&_th]:py-1">
            <thead>
              <tr>
                {columns.map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={index} className="tabular-nums">
                  <td className="text-center">{index + 1}</td>
                  <td className="min-w-24 break-words">{item.description || '—'}</td>
                  <td className="text-center">{item.unit || '—'}</td>
                  <td className="text-right">{formatNumber(item.quantity)}</td>
                  <td className="text-right">{formatNumber(item.unitPrice)}</td>
                  <td className="text-right">{formatNumber(item.amount)}</td>
                  <td className="text-right">
                    {/^[0-9.]+$/.test(item.taxRate) ? item.taxRate + '%' : item.taxRate || '—'}
                  </td>
                </tr>
              ))}
              {!items.length && (
                <tr>
                  <td colSpan={7} className="text-center">
                    Chưa trích xuất được dòng hàng hóa, dịch vụ.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              {totals.map(([label, value]) => (
                <tr key={label} className="font-normal last:font-bold">
                  <th scope="row" colSpan={5} className="text-right">
                    {label}
                  </th>
                  <td colSpan={2} className="text-right tabular-nums">
                    {formatNumber(value)}
                    {value != null && value !== '' && ' ' + currency}
                  </td>
                </tr>
              ))}
              {fields.totalInWords && (
                <tr>
                  <td colSpan={7}>
                    Số tiền viết bằng chữ: <strong className="italic">{fields.totalInWords}</strong>
                  </td>
                </tr>
              )}
            </tfoot>
          </table>
        </div>

        <footer className="grid grid-cols-2 gap-3 pt-3 text-center">
          <div>
            <p className="font-bold">Người mua hàng</p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
          </div>
          <div>
            <p className="font-bold">Người bán hàng</p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
          </div>
          <SignatureBlock portalCheck={portalCheck} hasSupersededPortal={hasSupersededPortal} />
        </footer>
      </article>
    </div>
  );
}
