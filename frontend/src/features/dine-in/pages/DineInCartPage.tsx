import { ShoppingBag, UtensilsCrossed } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PATHS, to } from "@/app/routes";
import { formatVnd } from "@/shared/lib";
import { Button } from "@/shared/ui";
import { countItems } from "../cart";
import { CartLineCard } from "../components/CartLineCard";
import { PageHeader } from "../components/PageHeader";
import { StickyActionBar } from "../components/StickyActionBar";
import { selectSubTotal, useDineInCartStore } from "../store";
import { CartErrorAlert } from "../components/CartErrorAlert";
import { ProductOptionsModal } from "../components/ProductOptionsModal";
import type { DineInCartLine, NewCartLine } from "../cart";
import type { MenuProduct } from "@/shared/types";

/** Giỏ hàng tại bàn. Giỏ gắn với phiên bàn nên khi chưa quét QR thì chỉ hiện hướng dẫn. */
export default function DineInCartPage() {
  const lines = useDineInCartStore((s) => s.lines);
  const tableCode = useDineInCartStore((s) => s.tableCode);
  const sessionId = useDineInCartStore((s) => s.tableSessionId);
  const navigate = useNavigate();
  const [editing, setEditing] = useState<DineInCartLine | null>(null);
  const updateLine = useDineInCartStore((s) => s.updateLine);
  const increment = useDineInCartStore((s) => s.increment);
  const decrement = useDineInCartStore((s) => s.decrement);
  const removeLine = useDineInCartStore((s) => s.removeLine);

  const subTotal = useDineInCartStore(selectSubTotal); // pricing◇ từ server
  const busy = useDineInCartStore((s) => s.pending > 0);
  const hasTable = sessionId !== null && tableCode;

  return (
    <div className="customer-page dine-in-cart-page min-h-screen bg-primary-50">
      <PageHeader title="Giỏ hàng của bạn" />

      {lines.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-6 py-20 text-center">
          <ShoppingBag className="size-12 text-primary-600" aria-hidden />
          <h2 className="text-h4">Giỏ hàng đang trống</h2>
          <p className="text-body text-gray-600">
            {hasTable
              ? "Chọn vài món từ thực đơn của bàn để bắt đầu."
              : "Quét mã QR trên bàn hoặc nhập mã bàn để bắt đầu gọi món."}
          </p>
          <Link
            to={hasTable ? to.dineInTable(tableCode) : PATHS.start}
            className="inline-flex h-10 items-center rounded-md bg-primary-600 px-4 text-body font-medium text-white hover:bg-primary-700"
          >
            {hasTable ? "Quay lại thực đơn" : "Bắt đầu đặt món"}
          </Link>
        </div>
      ) : (
        <div className="dine-in-cart-content space-y-5 px-4 pb-40 pt-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-primary-100 px-3 py-1.5 text-body font-medium text-primary-800">
            <UtensilsCrossed className="size-4" aria-hidden />
            Tại quán{tableCode ? ` · ${tableCode}` : ""}
          </div>

          <CartErrorAlert />
          <ul className="space-y-3" aria-label="Món đã chọn">
            {lines.map((l) => (
              <CartLineCard key={l.key} line={l} actions={{ increment, decrement, removeLine, editLine: setEditing }} />
            ))}
          </ul>

          <section aria-labelledby="order-summary">
            <h2 id="order-summary" className="mb-2 text-body-lg font-semibold">
              Tóm tắt đơn hàng
            </h2>
            <dl className="space-y-2 rounded-lg border border-primary-100 bg-white p-4">
              <div className="flex justify-between text-body text-gray-600">
                <dt>Tạm tính ({countItems(lines)} món)</dt>
                <dd className="font-medium text-gray-900">{formatVnd(subTotal)}</dd>
              </div>
              <div className="flex justify-between border-t border-gray-100 pt-3 text-body-lg font-semibold">
                <dt>Tổng cộng</dt>
                <dd className="text-primary-600">{formatVnd(subTotal)}</dd>
              </div>
            </dl>
          </section>

          <StickyActionBar total={formatVnd(subTotal)}>
            <Button size="lg" disabled={busy} onClick={() => navigate(PATHS.dineInCheckout)}>
              Tiến hành đặt hàng
            </Button>
          </StickyActionBar>
        </div>
      )}
      <ProductOptionsModal
        product={editing ? ({ id: editing.productId, name: editing.productName } as MenuProduct) : null}
        onClose={() => setEditing(null)}
        onAdd={() => undefined}
        initialLine={editing}
        onUpdate={(line: NewCartLine) => { if (editing) void updateLine(editing.key, line); setEditing(null); }}
      />
    </div>
  );
}
