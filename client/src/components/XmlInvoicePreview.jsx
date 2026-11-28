function formatNumber(value) {
  if (value == null || value === '') return '—';
  const [whole, fraction] = String(value).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fraction ? grouped + ',' + fraction : grouped;
}

function Detail({ label, children }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-words text-slate-800">{children || '—'}</dd>
    </div>
  );
}

function Party({ title, name, taxCode, address }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-900">
        {title}
      </h3>
      <dl className="space-y-1">
        <Detail label="Tên đơn vị">{name}</Detail>
        <Detail label="Mã số thuế">{taxCode}</Detail>
        <Detail label="Địa chỉ">{address}</Detail>
      </dl>
    </section>
  );
}

export default function XmlInvoicePreview({ data, processing }) {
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
  return (
    <div
      role="region"
      aria-label="Bản xem hóa đơn từ XML"
      tabIndex={0}
      className="p-3 sm:p-5 xl:max-h-[calc(100dvh-7rem)] xl:overflow-y-auto"
    >
      <article className="mx-auto max-w-3xl space-y-5 rounded-lg border border-slate-200 bg-white p-4 text-xs leading-relaxed shadow-sm sm:p-6">
        <header className="border-b border-slate-200 pb-4 text-center">
          <h2 className="text-lg font-semibold uppercase text-slate-900">
            Hóa đơn giá trị gia tăng
          </h2>
          <p className="mt-1 text-slate-600">Bản xem từ XML · Chưa xác minh chữ ký số</p>
          <dl className="mx-auto mt-4 max-w-72 space-y-1 text-left">
            <Detail label="Ký hiệu">{data.symbol}</Detail>
            <Detail label="Số hóa đơn">{data.number}</Detail>
            <Detail label="Ngày lập">{data.date?.split('-').reverse().join('/')}</Detail>
            <Detail label="Thanh toán">{data.paymentMethod}</Detail>
          </dl>
        </header>
        <Party
          title="Người bán"
          name={data.sellerName}
          taxCode={data.sellerTaxCode}
          address={data.sellerAddress}
        />
        <Party
          title="Người mua"
          name={data.buyerName}
          taxCode={data.buyerTaxCode}
          address={data.buyerAddress}
        />
        <section aria-labelledby="xml-invoice-items">
          <h3 id="xml-invoice-items" className="mb-2 font-semibold text-slate-900">
            Hàng hóa, dịch vụ
          </h3>
          {items.length ? (
            <div
              role="region"
              aria-label="Bảng hàng hóa, dịch vụ"
              tabIndex={0}
              className="overflow-x-auto rounded-md border border-slate-200"
            >
              <table className="w-full min-w-[28rem] text-left">
                <thead className="bg-slate-50 text-slate-700">
                  <tr>
                    <th scope="col" className="px-2 py-2">
                      STT
                    </th>
                    <th scope="col" className="px-2 py-2">
                      Tên hàng hóa, dịch vụ
                    </th>
                    <th scope="col" className="px-2 py-2">
                      ĐVT
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      SL
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Đơn giá
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Thành tiền
                    </th>
                    <th scope="col" className="px-2 py-2 text-right">
                      Thuế suất
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <tr key={index} className="border-t border-slate-200 tabular-nums">
                      <td className="px-2 py-2">{index + 1}</td>
                      <td className="min-w-28 break-words px-2 py-2">{item.description || '—'}</td>
                      <td className="px-2 py-2">{item.unit || '—'}</td>
                      <td className="px-2 py-2 text-right">{formatNumber(item.quantity)}</td>
                      <td className="px-2 py-2 text-right">{formatNumber(item.unitPrice)}</td>
                      <td className="px-2 py-2 text-right">{formatNumber(item.amount)}</td>
                      <td className="px-2 py-2 text-right">
                        {/^[0-9.]+$/.test(item.taxRate) ? item.taxRate + '%' : item.taxRate || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-slate-500">Chưa trích xuất được dòng hàng hóa, dịch vụ.</p>
          )}
        </section>
        <dl className="space-y-2 rounded-md bg-slate-50 p-3 tabular-nums">
          {[
            ['Tiền hàng trước thuế', data.subtotal],
            ['Tiền thuế GTGT', data.taxAmount],
            ['Tổng thanh toán', data.total],
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex justify-between gap-3 last:border-t last:border-slate-200 last:pt-2 last:text-sm last:font-semibold"
            >
              <dt>{label}</dt>
              <dd className="text-right">
                {formatNumber(value)}
                {value != null && value !== '' && ' ' + currency}
              </dd>
            </div>
          ))}
        </dl>
      </article>
    </div>
  );
}
