import { useState } from 'react';
import { ArrowLeft, Download, FileCheck, FileText, RefreshCw } from 'lucide-react';
import { isApiError, paymentApi } from '@/shared/api';
import { formatVnd, parseUtc } from '@/shared/lib';
import type { DeliveryInfoSnapshot, OrderDetail } from '@/shared/types';
import { Badge, Button, Skeleton } from '@/shared/ui';
import { OrderDeliveryInfo } from '@/features/orders/components/OrderDeliveryInfo';
import { deliveryInfoFromOrder } from '@/features/orders/components/deliveryInfo';
import { useIssueOrderInvoice, useOrderInvoice } from '../hooks/useCashier';
import { PAYMENT_METHOD_LABEL } from '../model';

const dateTime = (iso: string) => {
  const d = parseUtc(iso);
  return d ? d.toLocaleString('vi-VN', { hour12: false }) : '—';
};

const INVOICE_STATUS_LABEL: Record<string, string> = {
  Issued: 'Đã phát hành',
  Requested: 'Chờ phát hành',
  Cancelled: 'Đã hủy',
  Replaced: 'Đã thay thế',
  Adjusted: 'Đã điều chỉnh',
};

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-body">
      <dt className="text-gray-600">{label}</dt>
      <dd className={strong ? 'text-right font-semibold text-gray-900' : 'text-right text-gray-900'}>{value}</dd>
    </div>
  );
}

/** Hóa đơn điện tử của một đơn đã thanh toán. Mở/đóng/tải lại chỉ đọc dữ liệu (GET), không bao giờ gửi lại thanh toán. */
export function InvoicePanel({
  orderId,
  order,
  onBack,
}: {
  orderId: number;
  /** Đơn đang mở; dùng làm fallback cho API hóa đơn cũ chưa trả deliveryInfos. */
  order?: OrderDetail;
  onBack: () => void;
}) {
  const q = useOrderInvoice(orderId);
  const issueMutation = useIssueOrderInvoice(orderId);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const inv = q.data;
  const activeOrderCode = order?.orderCode ?? inv?.orders?.find((ref) => ref.id === orderId)?.orderCode;
  const deliveryInfo: DeliveryInfoSnapshot | null =
    inv?.deliveryInfos?.find(
      (info) => info.orderId === orderId || (!!activeOrderCode && info.orderCode === activeOrderCode),
    ) ?? (order ? deliveryInfoFromOrder(order) : null);
  const notFound = q.isError && isApiError(q.error) && q.error.code === 'INVOICE_NOT_FOUND';

  const handleDownloadPdf = async () => {
    if (!inv) return;
    setDownloadError(null);
    setDownloading(true);
    try {
      const blob = await paymentApi.downloadInvoice(inv.id);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `invoice_${inv.invoiceNumber ?? inv.id}.pdf`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setDownloadError(e instanceof Error ? e.message : 'Không thể tải file PDF hóa đơn.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section aria-label="Hóa đơn điện tử" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="size-4" aria-hidden />} onClick={onBack}>
          Quay lại
        </Button>
        {inv?.status === 'Issued' && (
          <Button
            variant="outline"
            size="sm"
            loading={downloading}
            leftIcon={<Download className="size-4" aria-hidden />}
            onClick={() => void handleDownloadPdf()}
          >
            Tải PDF
          </Button>
        )}
      </div>

      {q.isPending && (
        <div className="space-y-3" aria-busy aria-label="Đang tải hóa đơn">
          <Skeleton className="h-10" />
          <Skeleton className="h-32" />
        </div>
      )}

      {q.isError && (
        <div role="alert" className="rounded-lg border border-error/30 bg-error-soft p-4 text-error-strong">
          <p className="font-medium">Không mở được hóa đơn</p>
          <p className="text-body">{isApiError(q.error) ? q.error.message : 'Vui lòng thử lại.'}</p>
          {issueMutation.isError && (
            <p className="mt-1 text-caption">
              {isApiError(issueMutation.error) ? issueMutation.error.message : issueMutation.error.message}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" leftIcon={<RefreshCw className="size-4" aria-hidden />} onClick={() => void q.refetch()}>
              Thử lại
            </Button>
            {notFound && (
              <Button
                size="sm"
                loading={issueMutation.isPending}
                leftIcon={<FileCheck className="size-4" aria-hidden />}
                onClick={() => issueMutation.mutate({ buyerName: paymentApi.DEFAULT_RETAIL_BUYER_NAME })}
              >
                Phát hành hóa đơn bán lẻ
              </Button>
            )}
          </div>
        </div>
      )}

      {downloadError && (
        <p role="alert" className="rounded-md bg-error-soft p-2 text-caption text-error-strong">
          {downloadError}
        </p>
      )}

      {inv && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="flex items-center gap-2 font-heading text-h4 text-gray-900">
                <FileText className="size-5 text-primary-600" aria-hidden />
                Hóa đơn {inv.invoiceNumber ?? `#${inv.id}`}
              </p>
              <p className="text-caption text-gray-600">
                Ký hiệu {inv.symbol ?? '—'} · Mẫu {inv.templateCode ?? '—'} · Mã tra cứu {inv.lookupCode ?? '—'}
              </p>
            </div>
            <Badge tone={inv.status === 'Issued' ? 'success' : inv.status === 'Requested' ? 'warning' : 'neutral'}>
              {INVOICE_STATUS_LABEL[inv.status] ?? inv.status}
            </Badge>
          </div>

          {inv.status === 'Requested' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning-soft p-3 text-body text-warning-strong">
              <span>Hóa đơn đang chờ phát hành số điện tử.</span>
              <Button
                size="sm"
                loading={issueMutation.isPending}
                leftIcon={<FileCheck className="size-4" aria-hidden />}
                onClick={() => issueMutation.mutate(undefined)}
              >
                Phát hành ngay
              </Button>
            </div>
          )}

          <dl className="rounded-md bg-gray-50 p-3">
            <Row label="Đơn" value={inv.orders.length > 0 ? inv.orders.map((o) => `#${o.orderCode}`).join(', ') : `#${orderId}`} />
            <Row label="Giao dịch" value={inv.paymentId > 0 ? `#${inv.paymentId}` : '—'} />
            <Row label="Thanh toán lúc" value={dateTime(inv.paidAt)} />
            <Row label="Phương thức" value={PAYMENT_METHOD_LABEL[inv.paymentMethod] ?? inv.paymentMethod} />
            <Row label="Trạng thái thanh toán" value={inv.paymentStatus === 'Success' ? 'Thành công' : inv.paymentStatus} strong />
            <Row label="Người mua" value={inv.buyerName} />
            {inv.email && <Row label="Email" value={inv.email} />}
            {inv.buyerTaxCode && <Row label="Mã số thuế" value={inv.buyerTaxCode} />}
            {inv.buyerAddress && <Row label="Địa chỉ" value={inv.buyerAddress} />}
          </dl>

          {deliveryInfo && <OrderDeliveryInfo info={deliveryInfo} title="Thông tin giao hàng" />}

          <div className="overflow-x-auto rounded-md border border-gray-200">
            <table className="w-full text-left text-body">
              <caption className="sr-only">Chi tiết hóa đơn</caption>
              <thead className="bg-gray-50 text-caption uppercase text-gray-500">
                <tr>
                  <th scope="col" className="px-3 py-2">Món</th>
                  <th scope="col" className="px-3 py-2 text-right">SL</th>
                  <th scope="col" className="px-3 py-2 text-right">Đơn giá</th>
                  <th scope="col" className="px-3 py-2 text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {inv.items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-3 py-2">{i.description}</td>
                    <td className="px-3 py-2 text-right">{i.quantity}</td>
                    <td className="px-3 py-2 text-right">{formatVnd(i.unitPrice)}</td>
                    <td className="px-3 py-2 text-right font-medium">{formatVnd(i.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="border-t border-gray-100 pt-2">
            <Row label="Tạm tính" value={formatVnd(inv.grossAmount)} />
            {inv.discountAmount > 0 && <Row label="Giảm giá" value={`-${formatVnd(inv.discountAmount)}`} />}
            {inv.deliveryFee > 0 && <Row label="Phí giao hàng" value={formatVnd(inv.deliveryFee)} />}
            <div className="mt-1 flex items-baseline justify-between border-t border-gray-200 pt-2">
              <dt className="text-h4 text-gray-900">Tổng thanh toán</dt>
              <dd className="text-h3 text-primary-700">{formatVnd(inv.totalAmount)}</dd>
            </div>
            <p className="text-right text-caption text-gray-500">
              Trước VAT {formatVnd(inv.subtotalAmount)} · VAT {inv.vatRate}% {formatVnd(inv.vatAmount)}
            </p>
          </dl>
        </div>
      )}
    </section>
  );
}
