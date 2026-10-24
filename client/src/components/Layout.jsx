import { NavLink, Outlet, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Files,
  Upload,
  History,
  Settings,
  LogOut,
  ArrowUpRight,
  Command,
  Menu,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
const nav = [
  ['/', 'Tổng quan', LayoutDashboard],
  ['/invoices', 'Hồ sơ hóa đơn', Files],
  ['/upload', 'Tiếp nhận tài liệu', Upload],
  ['/history', 'Lịch sử hoạt động', History],
  ['/settings', 'Cấu hình', Settings],
];
export default function Layout() {
  const { user, logout } = useAuth(),
    [open, setOpen] = useState(false),
    [error, setError] = useState('');
  return (
    <div className="min-h-screen bg-[#f5f6f3]">
      {open && (
        <button
          aria-label="Đóng menu"
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[#0b2525] text-white transition-transform lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <Link to="/" className="flex items-center gap-3 px-7 py-8">
          <span className="grid size-9 place-items-center rounded-xl bg-[#c9edb0] text-[#143a29]">
            <Command size={22} />
          </span>
          <span className="text-xl font-semibold tracking-tight">
            SmartBill
          </span>
        </Link>
        <div className="px-7 pb-3 pt-4 text-[10px] font-semibold tracking-[.18em] text-white/35">
          QUẢN LÝ HÓA ĐƠN
        </div>
        <nav className="space-y-1 px-4">
          {nav.map(([to, label, Icon]) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-4 py-3 text-[13px] transition ${isActive ? 'bg-white/10 text-[#d2efbd]' : 'text-white/55 hover:bg-white/5 hover:text-white'}`
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mx-5 mt-auto rounded-xl border border-white/10 bg-white/5 p-4">
          <span className="text-[10px] tracking-widest text-[#c9edb0]">BẠN LUÔN KIỂM SOÁT</span>
          <p className="mt-2 text-xs leading-6 text-white/55">
            Đọc tài liệu, kiểm tra dữ liệu và lưu lại căn cứ cho mỗi quyết định.
          </p>
          <Link
            to="/upload"
            className="mt-3 flex items-center gap-2 text-xs font-medium text-[#c9edb0]"
          >
            Thêm hồ sơ mới <ArrowUpRight size={14} />
          </Link>
        </div>
        <div className="m-5 flex items-center gap-3 border-t border-white/10 pt-5">
          <div className="grid size-9 shrink-0 place-items-center rounded-full bg-[#d5e5cf] text-sm font-semibold text-[#23442a]">
            {user.name[0].toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium">{user.name}</p>
            <p className="mt-1 text-[10px] text-white/40">Người vận hành</p>
          </div>
          <button
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={() => logout().catch((e) => setError(e.message))}
            className="p-2 text-white/50 hover:text-white"
          >
            <LogOut size={16} />
          </button>
        </div>
        {error && <p className="px-5 pb-3 text-xs text-red-200">{error}</p>}
      </aside>
      <div className="lg:ml-64">
        <header className="flex h-20 items-center justify-between border-b border-slate-200/70 bg-white/70 px-5 lg:px-10">
          <div className="flex items-center gap-3">
            <button aria-label="Mở menu" className="p-2 lg:hidden" onClick={() => setOpen(true)}>
              <Menu size={20} />
            </button>
            <span className="text-xs text-slate-400">
              SmartBill <span className="px-2">/</span>{' '}
              <span className="font-medium text-slate-600">Không gian làm việc</span>
            </span>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] text-slate-600">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            Hóa đơn GTGT · VND
          </div>
        </header>
        <main className="mx-auto max-w-[1600px] px-5 py-8 lg:px-10 lg:py-10">
          <Outlet />
        </main>
        <footer className="px-10 pb-6 text-[10px] text-slate-400">
          SmartBill · Quyết định xét duyệt trong hệ thống là quyết định nội bộ.
        </footer>
      </div>
    </div>
  );
}
