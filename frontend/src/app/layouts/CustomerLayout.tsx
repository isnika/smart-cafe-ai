import { Fragment } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { ClipboardList, Coffee, Home, ShoppingCart, User } from "lucide-react";
import { PATHS } from "@/app/routes";
import { countItems } from "@/features/dine-in/cart";
import { useDineInCartStore } from "@/features/dine-in/store";
import { useOnlineCartStore } from "@/features/online-order/store";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { cn } from "@/shared/lib/cn";

const tabs = [
  { to: PATHS.home, label: "Trang chủ", icon: Home },
  { to: PATHS.menu, label: "Menu", icon: Coffee },
  { to: PATHS.cart, label: "Giỏ hàng", icon: ShoppingCart },
  { to: PATHS.orders, label: "Đơn hàng", icon: ClipboardList },
  { to: PATHS.profile, label: "Cá nhân", icon: User },
];

/** Khung cho khách: nội dung + bottom-nav. Khách chưa đăng nhập vẫn vào được. */
export function CustomerLayout() {
  const dineInCount = useDineInCartStore((s) => countItems(s.lines));
  // Cho phép kiểm tra giỏ Online trước khi chọn cách nhận món; vẫn giữ badge giỏ QR tại bàn.
  const onlineCount = useOnlineCartStore((s) => countItems(s.lines));
  const cartCount = onlineCount + dineInCount;
  return (
    <div className="customer-layout mx-auto min-h-screen max-w-2xl bg-primary-50">
      <main className="customer-main pb-24">
        <Outlet />
      </main>

      <nav
        aria-label="Điều hướng chính"
        className="customer-mobile-nav fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-2xl border-t border-primary-100 bg-white"
        style={{ paddingBottom: "var(--safe-bottom)" }}
      >
        <NavLink to={PATHS.home} className="customer-desktop-brand" aria-label="Smart Cafe – trang chủ">
          <span className="grid size-9 place-items-center rounded-lg bg-primary-600 text-white">
            <Coffee className="size-5" aria-hidden />
          </span>
          <span className="font-heading text-h3 text-gray-900">Smart Cafe</span>
        </NavLink>
        {tabs.map(({ to, label, icon: Icon }) => (
          <Fragment key={to}>
            {to === PATHS.profile && <NotificationBell />}
            <NavLink
              to={to}
              className={({ isActive }) =>
                cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-caption", isActive ? "font-semibold text-primary-600" : "text-gray-500")
              }
            >
              <span className="relative">
                <Icon className="size-5" aria-hidden />
                {to === PATHS.cart && cartCount > 0 && (
                  <span
                    aria-label={`${cartCount} món trong giỏ`}
                    className="absolute -right-2 -top-2 grid min-w-4 place-items-center rounded-full bg-accent-500 px-1 text-[10px] font-bold leading-4 text-white"
                  >
                    {cartCount}
                  </span>
                )}
              </span>
              {label}
            </NavLink>
          </Fragment>
        ))}
      </nav>
    </div>
  );
}
