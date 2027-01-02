import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, MapPin, Store } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { PATHS, to } from '@/app/routes';
import { useAuthStore } from '@/features/auth/store';
import { PageHeader } from '@/features/dine-in/components/PageHeader';
import { StickyActionBar } from '@/features/dine-in/components/StickyActionBar';
import { MAX_NOTE_LENGTH } from '@/features/dine-in/submit';
import { formatVnd } from '@/shared/lib';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { DeliveryModal } from '../components/DeliveryModal';
import { FulfillmentBadge } from '../components/FulfillmentBadge';
import { PriceSummary } from '../components/PriceSummary';
import { validateDelivery, validateInvoice } from '../delivery';
import { addressToDelivery, deliveryToAddressInput, pickDefaultAddress, sameAddress } from '../address';
import { useOnlineCheckout } from '../hooks/useCheckout';
import { useAddressBook } from '../hooks/useDefaultAddress';
import { useOnlinePricing } from '../hooks/usePricing';
import { browserRedirect, paymentOptionsFor, type PaymentChoice } from '../payment';
import { useOnlineCartStore, type DeliveryDetails } from '../store';
import { identityApi, paymentApi } from '@/shared/api';

const field = 'w-full rounded-lg border border-primary-100 bg-white px-4 py-3 text-body placeholder:text-gray-500 focus:border-primary-600 focus:outline-none';

/** Xác nhận đơn hàng Online: nhận hàng → thanh toán → hoá đơn → ghi chú → Đặt hàng. */
export default function OnlineCheckoutPage() {
  const navigate = useNavigate();
  const pricing = useOnlinePricing();
  const { fulfillmentType, lines, totals } = pricing;
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const saved = useOnlineCartStore((s) => s.delivery);
  const setDelivery = useOnlineCartStore((s) => s.setDelivery);
  const { submit, isSubmitting, error, pendingOrder } = useOnlineCheckout();
  // Sổ địa chỉ (GET /users/me/addresses): chưa chọn địa chỉ nào thì dùng địa chỉ mặc định.
  const addressBook = useAddressBook(fulfillmentType === 'Delivery');
  const defaultAddress = addressBook.data ? pickDefaultAddress(addressBook.data) : undefined;
  useEffect(() => {
    if (defaultAddress && !useOnlineCartStore.getState().delivery) setDelivery(addressToDelivery(defaultAddress));
  }, [defaultAddress, setDelivery]);

  const [method, setMethod] = useState<PaymentChoice | null>(null);
  const [invoiceOn, setInvoiceOn] = useState(false);
  const [companyInfo, setCompanyInfo] = useState('');
  const [invoiceError, setInvoiceError] = useState<string>();
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [addressError, setAddressError] = useState(false);
  // Đặt xong giỏ bị xoá → giữ trang trống thay vì nháy "giỏ trống" trước khi chuyển trang.
  const [done, setDone] = useState(false);

  const delivery: DeliveryDetails = saved ?? { receiverName: user?.fullName ?? '', phone: user?.phone ?? '', addressLine: '' };
  const deliveryOk = Object.keys(validateDelivery(delivery)).length === 0;
  const isDelivery = fulfillmentType === 'Delivery';
  const isZeroTotal = !pendingOrder && totals.total === 0;

  async function onConfirm() {
    const effectiveMethod = method ?? (isZeroTotal ? 'cod' : null);
    if (!effectiveMethod) return;
    if (isDelivery && !deliveryOk) {
      setAddressError(true);
      setEditing(true);
      return;
    }
    const invoiceMsg = validateInvoice({ enabled: invoiceOn, companyInfo });
    setInvoiceError(invoiceMsg);
    if (invoiceMsg) return;

    const result = await submit({
      method: effectiveMethod,
      ...(note.trim() ? { note } : {}),
      ...(pricing.appliedCode ? { voucherCode: pricing.appliedCode } : {}),
      ...(pricing.loyalty.redeemReward ? { redeemReward: true, rewardLineKey: pricing.loyalty.rewardLineKey } : {}),
    });
    if (!result) return;
    const { order, next } = result;
    void queryClient.invalidateQueries({ queryKey: ['engagement', 'loyalty'] });
    void queryClient.invalidateQueries({ queryKey: ['engagement', 'loyalty-transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['engagement', 'vouchers-available'] });
    if (invoiceOn) {
      try {
        await paymentApi.requestInvoice({ orderId: order.id, buyerName: user?.fullName || delivery.receiverName, buyerAddress: isDelivery ? delivery.addressLine : undefined, buyerTaxCode: companyInfo.trim() || undefined, email: user?.email || undefined });
      } catch (e) {
        // Đơn đã được đặt; giữ luồng thanh toán và thông báo để khách gửi yêu cầu sau ở hồ sơ.
        setInvoiceError(e instanceof Error ? `Đơn đã đặt nhưng chưa gửi được yêu cầu hóa đơn: ${e.message}` : 'Đơn đã đặt nhưng chưa gửi được yêu cầu hóa đơn.');
      }
    }
    setDone(true);
    if (next.kind === 'external') browserRedirect.assign(next.url); // chế độ thật: sang cổng VNPay/Momo
    else if (next.kind === 'gateway') navigate(next.path, { replace: true }); // mock: PaymentGatewayPage hiện có
    else navigate(to.paymentSuccess(String(order.id)), { replace: true, state: { paymentMethod: order.finalAmount === 0 ? null : effectiveMethod } }); // COD / 0đ
  }

  if (done) return null;

  // Đơn đã tạo nhưng chưa khởi tạo được thanh toán: giỏ cục bộ đã dọn, vẫn giữ trang để khách bấm "Thử lại".
  if ((lines.length === 0 || fulfillmentType === null) && !pendingOrder) {
    return (
      <div className="customer-page customer-checkout-page min-h-screen bg-primary-50">
        <PageHeader title="Xác nhận đơn hàng" back={PATHS.cart} />
        <div className="flex flex-col items-center gap-3 px-6 py-20 text-center">
          <h2 className="text-h4">Chưa có món để đặt</h2>
          <p className="text-body text-gray-600">Giỏ hàng đang trống. Hãy chọn món từ thực đơn.</p>
          <Link to={PATHS.menu} className="inline-flex h-10 items-center rounded-md bg-primary-600 px-4 text-body font-medium text-white hover:bg-primary-700">
            Xem thực đơn
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="customer-page customer-checkout-page min-h-screen bg-primary-50">
      <PageHeader title="Xác nhận đơn hàng" back>
        {fulfillmentType && <FulfillmentBadge type={fulfillmentType} />}
      </PageHeader>

      <div className="customer-checkout-content space-y-5 px-4 pb-44 pt-4">
        <section aria-labelledby="receive-title">
          <h2 id="receive-title" className="mb-2 text-body-lg font-semibold">
            {isDelivery ? 'Địa chỉ giao hàng' : 'Nhận tại quán'}
          </h2>
          {isDelivery ? (
            <div className={cn('flex items-start gap-3 rounded-lg border bg-white p-4', addressError && !deliveryOk ? 'border-error' : 'border-primary-100')}>
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-50 text-primary-600">
                <MapPin className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 text-body">
                {deliveryOk ? (
                  <>
                    <p className="font-semibold text-gray-900">{delivery.receiverName}</p>
                    <p className="text-gray-600">{delivery.phone}</p>
                    <p className="text-gray-600">{delivery.addressLine}</p>
                  </>
                ) : (
                  <p className="text-gray-600">Bạn chưa nhập địa chỉ giao hàng.</p>
                )}
                {addressError && !deliveryOk && <p role="alert" className="mt-1 text-caption text-error-strong">Vui lòng nhập đủ thông tin giao hàng.</p>}
              </div>
              <button type="button" onClick={() => setEditing(true)} className="shrink-0 text-body font-medium text-primary-600 hover:underline">
                {deliveryOk ? 'Thay đổi' : 'Thêm'}
              </button>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-lg border border-primary-100 bg-white p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-50 text-primary-600">
                <Store className="size-5" aria-hidden />
              </span>
              <p className="text-body text-gray-600">Bạn sẽ nhận món tại quầy khi đơn sẵn sàng.</p>
            </div>
          )}
        </section>

        <fieldset>
          <legend className="mb-2 text-body-lg font-semibold">Phương thức thanh toán</legend>
          <div role="radiogroup" aria-label="Phương thức thanh toán" className="space-y-3">
            {paymentOptionsFor(fulfillmentType).map(({ id, label, icon: Icon }) => {
              const selected = method === id;
              return (
                <label
                  key={id}
                  className={cn(
                    'flex cursor-pointer items-center justify-between rounded-lg border bg-white px-4 py-3.5',
                    selected ? 'border-primary-600 ring-1 ring-primary-600' : 'border-primary-100',
                  )}
                >
                  <span className="flex items-center gap-3 font-medium text-gray-900">
                    <Icon className="size-5 text-primary-600" aria-hidden />
                    {label}
                  </span>
                  <input type="radio" name="payment" value={id} checked={selected} onChange={() => setMethod(id)} className="size-5 accent-primary-600" />
                </label>
              );
            })}
          </div>
          {isZeroTotal ? (
            <p className="mt-2 text-caption text-success-strong">Đơn hàng 0đ đã được miễn phí thanh toán, bạn có thể bấm đặt hàng ngay.</p>
          ) : (
            !method && <p className="mt-2 text-caption text-gray-600">Chọn một phương thức để đặt hàng.</p>
          )}
        </fieldset>

        <section aria-labelledby="invoice-title" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 id="invoice-title" className="text-body-lg font-semibold">
              Xuất hóa đơn điện tử
            </h2>
            <button
              type="button"
              role="switch"
              aria-checked={invoiceOn}
              aria-labelledby="invoice-title"
              onClick={() => setInvoiceOn((v) => !v)}
              className={cn('relative h-7 w-12 rounded-full transition-colors', invoiceOn ? 'bg-primary-600' : 'bg-gray-300')}
            >
              <span className={cn('absolute top-0.5 size-6 rounded-full bg-white shadow transition-all', invoiceOn ? 'left-[22px]' : 'left-0.5')} />
            </button>
          </div>
          {invoiceOn && (
            <div className="rounded-lg border border-primary-100 bg-white p-3">
              <label htmlFor="invoice-info" className="mb-1 block text-caption text-gray-500">
                Mã số thuế &amp; Thông tin công ty
              </label>
              <input
                id="invoice-info"
                value={companyInfo}
                onChange={(e) => setCompanyInfo(e.target.value)}
                aria-invalid={!!invoiceError || undefined}
                className="h-10 w-full rounded-md bg-primary-50 px-3 text-body focus:outline-none focus:ring-2 focus:ring-primary-200"
              />
              {invoiceError && <p role="alert" className="mt-1 text-caption text-error-strong">{invoiceError}</p>}
            </div>
          )}
        </section>

        <div>
          <label htmlFor="order-note" className="mb-2 block text-body-lg font-semibold">
            Ghi chú đơn hàng
          </label>
          <textarea
            id="order-note"
            value={note}
            maxLength={MAX_NOTE_LENGTH}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ví dụ: Giao giờ hành chính, ít ngọt, nhiều đá…"
            rows={3}
            className={cn(field, 'resize-none')}
          />
        </div>

        {!pendingOrder && <PriceSummary totals={totals} showDeliveryFee={isDelivery} />}

        {(pricing.branchBlock ?? pricing.cartError) && (
          <p role="alert" className="text-caption text-error-strong">
            {pricing.branchBlock ?? pricing.cartError}
            {!pricing.branchBlock && pricing.cartError && <>{' '}<button type="button" className="font-medium underline" onClick={pricing.retryCart}>Thử lại</button></>}
          </p>
        )}

        {error && (
          <div role="alert" className="flex gap-2 rounded-lg border border-error/30 bg-error-soft p-3 text-body text-error-strong">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              <p className="font-medium">Chưa thể đặt hàng</p>
              <p>{error.message}</p>
              {error.retryable ? (
                <p className="mt-1">Giỏ hàng vẫn được giữ nguyên, bạn có thể bấm đặt hàng lại.</p>
              ) : (
                <p className="mt-1">
                  <Link to={PATHS.cart} className="font-medium underline">
                    Kiểm tra lại giỏ hàng
                  </Link>
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <StickyActionBar total={formatVnd(pendingOrder ? pendingOrder.finalAmount : totals.total)} label="Tổng cộng">
        <Button
          size="lg"
          loading={isSubmitting}
          disabled={(!method && !isZeroTotal) || (!pendingOrder && !pricing.ready)}
          className="rounded-full bg-accent-500 !text-white hover:bg-accent-600 active:bg-accent-700"
          onClick={() => void onConfirm()}
        >
          {isSubmitting ? 'Đang đặt hàng…' : error?.retryable ? 'Thử lại' : 'Đặt hàng'}
        </Button>
      </StickyActionBar>

      <DeliveryModal
        open={editing}
        initial={delivery}
        onClose={() => setEditing(false)}
        onSave={async (d) => {
          const addresses = await identityApi.listAddresses();
          const addressInput = deliveryToAddressInput(d, addresses.length === 0);
          if (!addresses.some((address) => sameAddress(address, addressInput))) {
            await identityApi.createAddress(addressInput);
            await queryClient.invalidateQueries({ queryKey: ['identity', 'addresses', user?.id] });
          }
          setDelivery(d);
          setAddressError(false);
          setEditing(false);
        }}
      />
    </div>
  );
}
