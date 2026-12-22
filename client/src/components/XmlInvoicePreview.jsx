import { Check } from 'lucide-react';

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

export const signatureLabels = {
  valid: 'Dữ liệu khớp chữ ký số',
  invalid: 'Chữ ký số hoặc dữ liệu không khớp',
  unsigned: 'Không có chữ ký số',
  unsupported: 'Chưa hỗ trợ kiểm tra',
  unverified: 'Chưa có kết quả kiểm tra',
};

function PartySignature({ result, role }) {
  const signatures = (result?.signatures || []).filter((signature) => signature.role === role);
  if (role === 'buyer' && !signatures.length) return null;
  const entries = signatures.length
    ? signatures
    : [
        {
          status: result?.signatures?.length ? 'unsigned' : result?.status || 'unverified',
        },
      ];
  return (
    <div
      role="group"
      aria-label={role === 'seller' ? 'Chữ ký người bán' : 'Chữ ký người mua'}
      className="mt-3 space-y-2 break-words font-sans text-xs"
    >
      {entries.map((signature, index) => {
        const status = signature.status || 'unverified';
        const verified = status === 'valid' && signature.coversInvoice === true;
        const signingDate = signature.signingTime?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/);
        const signer = signature.subject?.match(/(?:^|\n)CN=([^\n]+)/)?.[1] || signature.subject;
        return (
          <div
            key={index}
            className={`flex items-start gap-2 rounded border px-2.5 py-2 text-left ${verified ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900' : 'border-amber-200 bg-amber-50/70 text-amber-900'}`}
          >
            {verified && (
              <Check
                aria-label="Dữ liệu khớp chữ ký số"
                role="img"
                size={30}
                strokeWidth={3}
                className="shrink-0 text-emerald-600"
              />
            )}
            <div className="min-w-0">
              <p
                className={`font-semibold ${verified ? 'text-emerald-800' : status === 'invalid' ? 'text-red-700' : 'text-amber-900'}`}
              >
                {status === 'valid' && !signature.coversInvoice
                  ? 'Chưa xác nhận dữ liệu hóa đơn'
                  : signatureLabels[status] || signatureLabels.unverified}
              </p>
              {signer && <p className="mt-1">Người ký: {signer}</p>}
              {signingDate && (
                <p className="mt-0.5">
                  Ngày ký:{' '}
                  <time dateTime={signature.signingTime}>
                    {signingDate[3]}/{signingDate[2]}/{signingDate[1]}
                  </time>
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function XmlInvoicePreview({ data, fields = {}, extras = {}, processing }) {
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
            <PartySignature result={extras?.signatureVerification} role="buyer" />
          </div>
          <div>
            <p className="font-bold">Người bán hàng</p>
            <p className="italic">(Ký, ghi rõ họ tên)</p>
            <PartySignature result={extras?.signatureVerification} role="seller" />
          </div>
        </footer>
      </article>
    </div>
  );
}
