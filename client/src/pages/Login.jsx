import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ScanLine, CheckCheck, FolderCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Alert, Button } from '../components/ui';
import PasswordInput from '../components/PasswordInput';
import { SmartBillBrand } from '../components/SmartBillLogo';
export default function Login() {
  const navigate = useNavigate();
  const { login, setup, error: systemError, reload } = useAuth(),
    [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '' }),
    [mode, setMode] = useState('login'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const creating = setup || mode === 'register';
  function switchMode() {
    setMode((v) => (v === 'login' ? 'register' : 'login'));
    setForm((v) => ({ ...v, password: '', confirmPassword: '' }));
    setError('');
  }
  async function submit(e) {
    e.preventDefault();
    setError('');
    if (creating && form.password !== form.confirmPassword) {
      setError('Mật khẩu xác nhận chưa khớp.');
      return;
    }
    setBusy(true);
    try {
      await login(form, setup ? 'setup' : creating ? 'register' : 'login');
      navigate('/', { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid min-h-screen bg-[#f5f6f3] lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#0b2525] p-14 text-white lg:flex">
        <SmartBillBrand subtitle="ĐỐI CHIẾU HÓA ĐƠN" tone="dark" size={40} />
        <div className="relative z-10">
          <p className="mb-5 text-xs tracking-[.25em] text-[#c9edb0]">
            TỪ TÀI LIỆU ĐẾN DỮ LIỆU TIN CẬY
          </p>
          <h1 className="max-w-lg text-5xl leading-[1.15] font-medium tracking-tight">
            Mỗi hóa đơn.
            <br />
            Một hồ sơ rõ ràng.
          </h1>
          <p className="mt-7 max-w-sm text-sm leading-7 text-white/55">
            Trích xuất thông tin, kiểm tra với bản gốc và lưu lại căn cứ cho từng quyết định.
          </p>
          <div className="mt-12 space-y-5">
            {[
              [ScanLine, 'Tiếp nhận ảnh, PDF và XML'],
              [CheckCheck, 'Kiểm tra dữ liệu và đối chiếu nguồn'],
              [FolderCheck, 'Lưu hồ sơ, bằng chứng và lịch sử'],
            ].map(([Icon, t]) => (
              <div key={t} className="flex items-center gap-3 text-sm text-white/75">
                <Icon size={18} className="text-[#c9edb0]" />
                {t}
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-white/30">Không gian xử lý hóa đơn GTGT của bạn.</p>
        <div className="pointer-events-none absolute -right-44 top-1/3 size-[600px] rounded-full border border-white/5" />
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <form onSubmit={submit} className="w-full max-w-sm">
          <div className="mb-6 lg:hidden">
            <SmartBillBrand subtitle="ĐỐI CHIẾU HÓA ĐƠN" tone="light" size={34} />
          </div>
          <span className="mb-8 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-800">
            KHÔNG GIAN RIÊNG · VAI TRÒ NGƯỜI VẬN HÀNH
          </span>
          <h2 className="text-3xl font-semibold tracking-tight">
            {setup
              ? 'Thiết lập tài khoản'
              : creating
                ? 'Tạo tài khoản SmartBill'
                : 'Chào mừng trở lại'}
          </h2>
          <p className="mb-8 mt-3 text-sm leading-6 text-slate-500">
            {setup
              ? 'Tạo tài khoản người vận hành đầu tiên để bắt đầu quản lý hồ sơ.'
              : creating
                ? 'Đăng ký để có không gian quản lý và đối chiếu hóa đơn của riêng bạn.'
                : 'Đăng nhập để tiếp tục xử lý và đối chiếu hóa đơn.'}
          </p>
          <div className="mb-5">
            <Alert>{systemError || error}</Alert>
          </div>
          <div className="space-y-5">
            {creating && (
              <label className="block text-sm">
                Họ và tên
                <input
                  className="input mt-2"
                  autoComplete="name"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
            )}
            <label className="block text-sm">
              Email
              <input
                className="input mt-2"
                type="email"
                autoComplete="username"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </label>
            <PasswordInput
              key={`password-${creating}`}
              id="password"
              label="Mật khẩu"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete={creating ? 'new-password' : 'current-password'}
              disabled={busy}
            />
            {creating && (
              <>
                <p className="text-[11px] text-slate-400">Mật khẩu cần từ 8 đến 128 ký tự.</p>
                <PasswordInput
                  id="confirm-password"
                  label="Xác nhận mật khẩu"
                  value={form.confirmPassword}
                  onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                  autoComplete="new-password"
                  disabled={busy}
                />
              </>
            )}
            <Button
              type="submit"
              busy={busy}
              disabled={!!systemError}
              className="w-full justify-center py-3"
            >
              {setup ? 'Tạo tài khoản và bắt đầu' : creating ? 'Đăng ký' : 'Đăng nhập'}
              <ArrowRight size={16} />
            </Button>
            {systemError && (
              <Button
                type="button"
                variant="secondary"
                onClick={reload}
                className="w-full justify-center"
              >
                Kiểm tra kết nối lại
              </Button>
            )}
          </div>
          {!setup && (
            <p className="mt-6 text-center text-sm text-slate-500">
              {creating ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '}
              <button
                type="button"
                disabled={busy}
                onClick={switchMode}
                className="font-semibold text-emerald-800 hover:underline"
              >
                {creating ? 'Đăng nhập' : 'Đăng ký tài khoản'}
              </button>
            </p>
          )}
          <p className="mt-6 text-xs leading-6 text-slate-400">
            Mỗi tài khoản quản lý hồ sơ riêng với vai trò người vận hành. Thao tác xử lý và tự xét
            duyệt nội bộ được lưu lịch sử.
          </p>
        </form>
      </section>
    </div>
  );
}
