import type { DeliveryInfoSnapshot } from '@/shared/types';

function present(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export interface OrderDeliveryInfoProps {
  info: DeliveryInfoSnapshot;
  title?: string;
  className?: string;
}

/** Hiển thị snapshot giao hàng của một đơn; không bao giờ suy ra từ địa chỉ hồ sơ. */
export function OrderDeliveryInfo({ info, title = 'Thông tin giao hàng', className = '' }: OrderDeliveryInfoProps) {
  if (info.fulfillmentType !== 'Delivery') return null;

  const fields = [info.deliveryName, info.deliveryPhone, info.deliveryAddress, info.deliveryNote];
  const hasAny = fields.some(present);
  const orderLabel = present(info.orderCode) ? ` · #${info.orderCode.trim()}` : '';

  return (
    <section
      aria-label={`${title}${orderLabel}`}
      className={`rounded-lg border border-primary-100 bg-white p-4 ${className}`.trim()}
    >
      <h2 className="mb-2 text-body-lg font-semibold text-gray-900">
        {title}
        {orderLabel && <span className="text-caption font-normal text-gray-500">{orderLabel}</span>}
      </h2>

      {!hasAny ? (
        <p className="text-body text-gray-500">Chưa có thông tin giao hàng</p>
      ) : (
        <dl className="space-y-2 text-body">
          {present(info.deliveryName) && (
            <div>
              <dt className="text-caption text-gray-500">Tên người nhận</dt>
              <dd className="break-words font-medium text-gray-900">{info.deliveryName.trim()}</dd>
            </div>
          )}
          {present(info.deliveryPhone) && (
            <div>
              <dt className="text-caption text-gray-500">Số điện thoại</dt>
              <dd className="break-words text-gray-900">{info.deliveryPhone.trim()}</dd>
            </div>
          )}
          {present(info.deliveryAddress) && (
            <div>
              <dt className="text-caption text-gray-500">Địa chỉ giao hàng</dt>
              <dd className="break-words whitespace-pre-wrap text-gray-900">{info.deliveryAddress.trim()}</dd>
            </div>
          )}
          {present(info.deliveryNote) && (
            <div>
              <dt className="text-caption text-gray-500">Ghi chú giao hàng</dt>
              <dd className="break-words whitespace-pre-wrap text-gray-900">{info.deliveryNote.trim()}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
