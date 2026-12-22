const labels = {
  valid: 'Dữ liệu khớp chữ ký số',
  invalid: 'Chữ ký số hoặc dữ liệu không khớp',
  unsigned: 'Không có chữ ký số',
  unsupported: 'Chưa hỗ trợ kiểm tra',
  unverified: 'Chưa có kết quả kiểm tra',
};
export default function XmlSignatureVerification({ result }) {
  const status = result?.status || 'unverified';
  return (
    <section
      aria-label="Kiểm tra chữ ký số"
      className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs font-sans"
    >
      <p className="font-semibold">Kiểm tra chữ ký số</p>
      <p className={`mt-2 font-medium ${status === 'invalid' ? 'text-red-700' : 'text-slate-700'}`}>
        {labels[status] || labels.unverified}
      </p>
    </section>
  );
}
