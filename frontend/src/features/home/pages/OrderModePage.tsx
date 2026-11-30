import { useState } from "react";
import { Coffee, QrCode, ShoppingBag, Sparkles } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { PATHS } from "@/app/routes";
import { Button, Modal } from "@/shared/ui";
import { QrScanner } from "../components/QrScanner";
import { TableCodeForm } from "../components/TableCodeForm";

/** Order Mode Selection (entry). Công khai. Giao hàng / Mang đi mở luồng Online (menu → giỏ → checkout); quét QR / nhập mã bàn mở luồng Dine-in. */
export default function OrderModePage() {
  const [scanHelp, setScanHelp] = useState(false);
  const [manual, setManual] = useState(false);
  const navigate = useNavigate();

  return (
    <main
      className="customer-entry-page mx-auto flex min-h-screen max-w-md flex-col bg-primary-50 px-5"
      style={{
        paddingTop: "calc(var(--safe-top) + 1.5rem)",
        paddingBottom: "calc(var(--safe-bottom) + 2rem)",
      }}
    >
      <div className="customer-entry-layout">
        <div className="customer-entry-intro">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-lg bg-primary-600 text-white">
              <Coffee className="size-5" aria-hidden />
            </span>
            <span className="font-heading text-h3 text-gray-900">Smart Cafe</span>
          </div>

          <h1 className="mt-10 font-heading text-h1 text-gray-900">
            Bạn muốn đặt món thế nào?
          </h1>
          <p className="mt-2 text-body-lg text-gray-600">
            Một ly ngon, theo cách của bạn. Chọn hình thức đặt món để bắt đầu.
          </p>

          <div className="customer-entry-desktop-note" aria-label="Giới thiệu Smart Cafe">
            <div className="customer-entry-desktop-note__icon"><Sparkles className="size-5" aria-hidden /></div>
            <div>
              <p className="font-heading text-body-lg font-semibold text-gray-900">Trải nghiệm đề xuất món theo sở thích</p>
              <p className="mt-1 text-body text-gray-600">Chọn món dễ dàng, tuỳ chỉnh theo khẩu vị và nhận thông báo khi đơn sẵn sàng.</p>
            </div>
          </div>
        </div>

        <div className="customer-entry-options">
          <p className="customer-entry-options__eyebrow">Bắt đầu đặt món</p>
          <section
            aria-labelledby="mode-dine-in"
            className="mt-6 rounded-xl border border-primary-100 bg-white p-5 shadow-card"
          >
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-lg bg-primary-50 text-primary-600">
                <QrCode className="size-6" aria-hidden />
              </span>
              <h2 id="mode-dine-in" className="text-h3 text-gray-900">
                Tôi đang ở quán
              </h2>
            </div>
            <p className="mt-4 text-body text-gray-600">
              Quét QR trên bàn để xem menu và đặt món trực tiếp tại bàn của bạn.
            </p>
            <Button
              size="lg"
              fullWidth
              className="mt-4 rounded-full"
              onClick={() => setScanHelp(true)}
            >
              Quét QR bàn
            </Button>
            <button
              type="button"
              onClick={() => setManual(true)}
              className="mt-3 block w-full rounded-md py-1 text-center text-body font-semibold text-primary-600 hover:underline"
            >
              Nhập mã bàn
            </button>
          </section>

          <section
            aria-labelledby="mode-online"
            className="mt-4 rounded-xl border border-primary-100 bg-white p-5 shadow-card"
          >
            <div className="flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-lg bg-primary-50 text-primary-600">
                <ShoppingBag className="size-6" aria-hidden />
              </span>
              <h2 id="mode-online" className="text-h3 text-gray-900">
                Đặt hàng trực tuyến
              </h2>
            </div>
            <p className="mt-4 text-body text-gray-600">
              Chọn món và kiểm tra giỏ hàng trước, sau đó chọn giao hàng trực tuyến hoặc mang đi.
            </p>
            <Button size="lg" fullWidth className="mt-4 rounded-full" onClick={() => navigate(PATHS.menu)}>
              Xem thực đơn
            </Button>
          </section>
        </div>
      </div>

      <div className="mt-auto pt-10 text-center">
        <Link
          to={PATHS.home}
          className="customer-entry-home-link inline-flex h-11 items-center justify-center rounded-full border border-primary-200 bg-white px-5 text-body font-semibold text-primary-700 shadow-sm hover:bg-primary-50"
        >
          Về Trang chủ
        </Link>
      </div>

      <Modal
        open={scanHelp}
        onClose={() => setScanHelp(false)}
        title="Quét QR trên bàn"
        size="sm"
      >
        <QrScanner
          onDone={() => setScanHelp(false)}
          onManual={() => {
            setScanHelp(false);
            setManual(true);
          }}
        />
      </Modal>

      <Modal
        open={manual}
        onClose={() => setManual(false)}
        title="Nhập mã bàn"
        size="sm"
      >
        <TableCodeForm onDone={() => setManual(false)} />
      </Modal>

    </main>
  );
}
