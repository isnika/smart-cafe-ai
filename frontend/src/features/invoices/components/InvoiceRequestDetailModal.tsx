import { useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  Mail,
  MessageSquareWarning,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatInvoiceDateTime,
  INVOICE_EMAIL_STATUS_META,
  INVOICE_REQUEST_STATUS_META,
} from '@/features/invoices/invoice-status-ui';
import { invoiceRequestApi, isApiError, orderApi } from '@/shared/api';
import type { InvoiceRequestDetail } from '@/shared/api/invoice-request';
import { formatVnd } from '@/shared/lib';
import { Badge, Button, Modal, Skeleton } from '@/shared/ui';
import { OrderDeliveryInfo } from '@/features/orders/components/OrderDeliveryInfo';
import { deliveryInfoFromOrder } from '@/features/orders/components/deliveryInfo';

export interface InvoiceRequestDetailModalProps {
  requestId: number | null;
  open: boolean;
  onClose: () => void;
  /** 'cashier' hiển thị đầy đủ thao tác nghiệp vụ của thu ngân; 'viewer' chỉ xem & tải (Manager / Admin). */
  mode: 'cashier' | 'viewer';
  allowDownload?: boolean;
}

export function InvoiceRequestDetailModal({
  requestId,
  open,
  onClose,
  mode,
  allowDownload = true,
}: InvoiceRequestDetailModalProps) {
  const qc = useQueryClient();
  const [confirmIssueOpen, setConfirmIssueOpen] = useState(false);
  const [confirmRetryOpen, setConfirmRetryOpen] = useState(false);
  const [reasonMode, setReasonMode] = useState<'need_info' | 'reject' | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'pdf' | 'xml' | null>(null);

  const detailQuery = useQuery({
    queryKey: ['vat-invoice-request', 'detail', requestId],
    enabled: open && requestId !== null,
    queryFn: ({ signal }) => invoiceRequestApi.getInvoiceRequestById(requestId!, { signal }),
  });

  const req: InvoiceRequestDetail | undefined = detailQuery.data;

  // API hóa đơn mới trả snapshot theo từng orderId. Với API cũ, đọc lại đúng các đơn liên kết
  // để không lấy địa chỉ mặc định của tài khoản hoặc giữ dữ liệu của modal trước.
  const linkedOrderQueries = useQueries({
    queries: (req?.orderIds ?? []).map((orderId) => ({
      queryKey: ['orders', 'detail', orderId],
      enabled: open && !(req?.deliveryInfos?.length),
      retry: false,
      queryFn: () => orderApi.getOrder(orderId),
    })),
  });
  const deliveryInfos = req?.deliveryInfos?.length
    ? req.deliveryInfos
    : linkedOrderQueries.flatMap((query) => (query.data ? [deliveryInfoFromOrder(query.data)] : []));

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['vat-invoice-requests'] });
    void qc.invalidateQueries({ queryKey: ['vat-invoice-stats'] });
    if (requestId) {
      void qc.invalidateQueries({ queryKey: ['vat-invoice-request', 'detail', requestId] });
    }
  };

  const processMutation = useMutation({
    mutationFn: () => invoiceRequestApi.processInvoiceRequest(req!.id, { version: req!.version }),
    onSuccess: (updated) => {
      setConfirmIssueOpen(false);
      invalidateAll();
      if (updated.status === 'ISSUED') {
        toast.success(`Đã phát hành hóa đơn VAT số ${updated.invoice?.invoiceNumber ?? ''}.`);
      } else if (updated.status === 'FAILED') {
        toast.error(updated.failureReason ?? 'Nhà cung cấp hóa đơn báo lỗi phát hành.');
      }
    },
    onError: (err) => {
      setConfirmIssueOpen(false);
      invalidateAll();
      toast.error(isApiError(err) ? err.message : 'Không thể xử lý phát hành hóa đơn.');
    },
  });

  const retryMutation = useMutation({
    mutationFn: () => invoiceRequestApi.retryInvoiceRequest(req!.id, { version: req!.version }),
    onSuccess: (updated) => {
      setConfirmRetryOpen(false);
      invalidateAll();
      if (updated.status === 'ISSUED') {
        toast.success(`Đối soát / phát hành lại thành công hóa đơn số ${updated.invoice?.invoiceNumber ?? ''}.`);
      } else {
        toast.error(updated.failureReason ?? 'Thực hiện lại vẫn thất bại.');
      }
    },
    onError: (err) => {
      setConfirmRetryOpen(false);
      invalidateAll();
      toast.error(isApiError(err) ? err.message : 'Không thể thực hiện lại lúc này.');
    },
  });

  const needInfoMutation = useMutation({
    mutationFn: (reason: string) =>
      invoiceRequestApi.requestAdditionalInformation(req!.id, { reason, version: req!.version }),
    onSuccess: () => {
      toast.success('Đã gửi yêu cầu bổ sung thông tin tới khách hàng.');
      setReasonMode(null);
      setReasonText('');
      setReasonError(null);
      invalidateAll();
    },
    onError: (err) => {
      invalidateAll();
      toast.error(isApiError(err) ? err.message : 'Không thể gửi yêu cầu bổ sung thông tin.');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (reason: string) =>
      invoiceRequestApi.rejectInvoiceRequest(req!.id, { reason, version: req!.version }),
    onSuccess: () => {
      toast.success('Đã từ chối yêu cầu xuất hóa đơn VAT.');
      setReasonMode(null);
      setReasonText('');
      setReasonError(null);
      invalidateAll();
    },
    onError: (err) => {
      invalidateAll();
      toast.error(isApiError(err) ? err.message : 'Không thể từ chối yêu cầu.');
    },
  });

  const resendEmailMutation = useMutation({
    mutationFn: () => invoiceRequestApi.resendInvoiceEmail(req!.id),
    onSuccess: (updated) => {
      invalidateAll();
      if (updated.emailStatus === 'SENT') {
        toast.success(`Đã gửi lại email hóa đơn tới ${updated.email}.`);
      } else {
        toast.error(updated.emailLastError ?? 'Gửi lại email thất bại.');
      }
    },
    onError: (err) => {
      toast.error(isApiError(err) ? err.message : 'Không thể gửi lại email hóa đơn.');
    },
  });

  const handleSubmitReason = () => {
    const trimmed = reasonText.trim();
    if (!trimmed) {
      setReasonError('Bắt buộc nhập lý do cụ thể.');
      return;
    }
    setReasonError(null);
    if (reasonMode === 'need_info') {
      needInfoMutation.mutate(trimmed);
    } else if (reasonMode === 'reject') {
      rejectMutation.mutate(trimmed);
    }
  };

  const handleDownload = async (format: 'pdf' | 'xml') => {
    if (!req?.invoice) return;
    setDownloading(format);
    try {
      const blob = await invoiceRequestApi.downloadInvoiceFile(req.invoice.id, format, {
        lookupCode: req.invoice.lookupCode,
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `invoice_${req.invoice.invoiceNumber ?? req.invoice.id}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Không thể tải file ${format.toUpperCase()}.`);
    } finally {
      setDownloading(null);
    }
  };

  const anyBusy =
    processMutation.isPending ||
    retryMutation.isPending ||
    needInfoMutation.isPending ||
    rejectMutation.isPending ||
    resendEmailMutation.isPending;

  return (
    <>
      <Modal
        open={open}
        onClose={() => !anyBusy && onClose()}
        title={req ? `Chi tiết yêu cầu VAT #${req.requestCode}` : 'Chi tiết yêu cầu hóa đơn VAT'}
        size="lg"
      >
        {detailQuery.isPending && (
          <div className="space-y-3" aria-busy>
            <Skeleton className="h-12" />
            <Skeleton className="h-32" />
            <Skeleton className="h-32" />
          </div>
        )}

        {detailQuery.isError && (
          <div role="alert" className="rounded-lg border border-error/30 bg-error-soft p-4 text-body text-error-strong">
            {isApiError(detailQuery.error)
              ? detailQuery.error.message
              : 'Không tải được chi tiết yêu cầu xuất hóa đơn.'}
          </div>
        )}

        {req && (
          <div className="space-y-4">
            {/* Header trạng thái */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
              <div>
                <p className="text-body font-semibold text-gray-900">
                  {req.branchName} · Giao dịch #{req.paymentId}
                  {req.paymentTransactionId ? ` (${req.paymentTransactionId})` : ''}
                </p>
                <p className="text-caption text-gray-600">
                  Thời gian gửi yêu cầu: <strong>{formatInvoiceDateTime(req.requestedAt)}</strong>
                  {req.acceptedBy ? ` · Tiếp nhận: ${req.acceptedBy}` : ''}
                  {req.processedBy ? ` · Xử lý bởi: ${req.processedBy}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={INVOICE_REQUEST_STATUS_META[req.status].tone}>
                  {INVOICE_REQUEST_STATUS_META[req.status].label}
                </Badge>
                <Badge tone={INVOICE_EMAIL_STATUS_META[req.emailStatus].tone}>
                  {INVOICE_EMAIL_STATUS_META[req.emailStatus].label}
                </Badge>
              </div>
            </div>

            {req.failureReason && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-error/40 bg-error-soft p-3 text-body text-error-strong">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  <p className="font-semibold">Lý do phát hành thất bại:</p>
                  <p>{req.failureReason}</p>
                </div>
              </div>
            )}

            {req.emailLastError && req.emailStatus === 'FAILED' && (
              <div role="alert" className="rounded-lg border border-warning bg-warning-soft p-3 text-caption text-warning-strong">
                <strong>Lỗi gửi email gần nhất:</strong> {req.emailLastError} (Trạng thái hóa đơn vẫn giữ nguyên).
              </div>
            )}

            {/* Thông tin doanh nghiệp & khách hàng */}
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-gray-200 p-3">
                <h4 className="mb-2 text-caption font-semibold uppercase tracking-wide text-gray-500">
                  Thông tin doanh nghiệp xuất HĐ
                </h4>
                <dl className="space-y-1 text-body">
                  <div>
                    <dt className="text-caption text-gray-500">Tên doanh nghiệp</dt>
                    <dd className="font-semibold text-gray-900">{req.companyName}</dd>
                  </div>
                  <div>
                    <dt className="text-caption text-gray-500">Mã số thuế</dt>
                    <dd className="font-mono font-semibold text-primary-700">{req.taxCode}</dd>
                  </div>
                  <div>
                    <dt className="text-caption text-gray-500">Địa chỉ ĐKKD</dt>
                    <dd className="text-gray-800">{req.companyAddress}</dd>
                  </div>
                </dl>
              </div>

              <div className="rounded-lg border border-gray-200 p-3">
                <h4 className="mb-2 text-caption font-semibold uppercase tracking-wide text-gray-500">
                  Khách hàng & Giao dịch thanh toán
                </h4>
                <dl className="space-y-1 text-body">
                  <div className="flex justify-between gap-2">
                    <dt className="text-caption text-gray-500">Người mua:</dt>
                    <dd className="font-medium text-gray-900">{req.buyerName || 'Không ghi tên cá nhân'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-caption text-gray-500">Email nhận HĐ:</dt>
                    <dd className="font-medium text-gray-900">{req.email}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-caption text-gray-500">Số điện thoại:</dt>
                    <dd className="text-gray-800">{req.phone || '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-caption text-gray-500">Phương thức TT:</dt>
                    <dd className="font-medium text-gray-900">
                      {req.paymentMethod ?? '—'} · {req.paidAt ? formatInvoiceDateTime(req.paidAt) : ''}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-caption text-gray-500">Đơn hàng:</dt>
                    <dd className="font-medium text-gray-900">
                      {req.orderCodes.length > 0
                        ? req.orderCodes.map((c) => `#${c}`).join(', ')
                        : req.orderIds.map((id) => `#${id}`).join(', ')}
                    </dd>
                  </div>
                  {req.note && (
                    <div className="pt-1">
                      <dt className="text-caption text-gray-500">Ghi chú:</dt>
                      <dd className="rounded bg-gray-50 p-1.5 text-caption text-gray-800">{req.note}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </div>

            {deliveryInfos.map((info) => (
              <OrderDeliveryInfo
                key={`${info.orderId ?? 'unknown'}-${info.orderCode ?? ''}`}
                info={info}
                title="Thông tin giao hàng"
              />
            ))}

            {/* Danh sách sản phẩm & chi tiết thuế suất */}
            <div className="rounded-lg border border-gray-200 p-3">
              <h4 className="mb-2 text-caption font-semibold uppercase tracking-wide text-gray-500">
                Danh sách hàng hóa, dịch vụ & Thuế suất GTGT
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-caption">
                  <thead>
                    <tr className="border-b border-gray-200 text-gray-500">
                      <th className="py-1.5 pr-2">#</th>
                      <th className="px-2 py-1.5">Hàng hóa, dịch vụ</th>
                      <th className="px-2 py-1.5 text-right">SL</th>
                      <th className="px-2 py-1.5 text-right">Đơn giá trước thuế</th>
                      <th className="px-2 py-1.5 text-right">Thành tiền trước thuế</th>
                      <th className="px-2 py-1.5 text-center">Thuế suất</th>
                      <th className="px-2 py-1.5 text-right">Tiền thuế</th>
                      <th className="py-1.5 pl-2 text-right">Tổng cộng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 text-gray-800">
                    {req.items.map((it) => (
                      <tr key={it.lineNo}>
                        <td className="py-1.5 pr-2">{it.lineNo}</td>
                        <td className="px-2 py-1.5 font-medium">{it.description}</td>
                        <td className="px-2 py-1.5 text-right">{it.quantity}</td>
                        <td className="px-2 py-1.5 text-right">{formatVnd(it.unitPrice)}</td>
                        <td className="px-2 py-1.5 text-right">{formatVnd(it.subtotalAmount)}</td>
                        <td className="px-2 py-1.5 text-center">{it.vatRate}%</td>
                        <td className="px-2 py-1.5 text-right">{formatVnd(it.vatAmount)}</td>
                        <td className="py-1.5 pl-2 text-right font-semibold">{formatVnd(it.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-col items-end gap-1 border-t border-gray-200 pt-2 text-body">
                <div className="flex w-full max-w-xs justify-between text-caption text-gray-600">
                  <span>Tổng tiền trước thuế:</span>
                  <strong className="text-gray-900">{formatVnd(req.subtotalAmount)}</strong>
                </div>
                <div className="flex w-full max-w-xs justify-between text-caption text-gray-600">
                  <span>Tổng tiền thuế GTGT:</span>
                  <strong className="text-gray-900">{formatVnd(req.taxAmount)}</strong>
                </div>
                <div className="flex w-full max-w-xs justify-between text-body font-bold text-primary-700">
                  <span>Tổng tiền đã thanh toán:</span>
                  <span>{formatVnd(req.totalAmount)}</span>
                </div>
              </div>
            </div>

            {/* Thông tin hóa đơn đã phát hành */}
            {req.invoice && (
              <div className="rounded-lg border border-success/40 bg-success-soft/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-gray-900">
                      Hóa đơn số: {req.invoice.invoiceNumber} ({req.invoice.symbol} · {req.invoice.templateCode})
                    </p>
                    <p className="text-caption text-gray-600">
                      Mã tra cứu: <strong>{req.invoice.lookupCode ?? '—'}</strong> · Phát hành lúc{' '}
                      {formatInvoiceDateTime(req.invoice.issuedAt)}
                      {req.invoice.relationType === 'Replace' && req.invoice.relatedInvoiceId
                        ? ` · Thay thế HĐ #${req.invoice.relatedInvoiceId}`
                        : ''}
                    </p>
                  </div>
                  {allowDownload && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        loading={downloading === 'pdf'}
                        disabled={downloading !== null}
                        leftIcon={<Download className="size-4" aria-hidden />}
                        onClick={() => void handleDownload('pdf')}
                      >
                        Tải PDF
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={downloading === 'xml'}
                        disabled={downloading !== null}
                        leftIcon={<FileCode2 className="size-4" aria-hidden />}
                        onClick={() => void handleDownload('xml')}
                      >
                        Tải XML
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Form nhập lý do khi Thu ngân bấm Yêu cầu bổ sung hoặc Từ chối */}
            {mode === 'cashier' && reasonMode && (
              <div className="space-y-2 rounded-lg border border-warning bg-warning-soft/40 p-3">
                <label htmlFor="cashier-reason-input" className="block text-body font-semibold text-gray-900">
                  {reasonMode === 'need_info'
                    ? 'Lý do yêu cầu khách hàng bổ sung thông tin (bắt buộc) *'
                    : 'Lý do từ chối yêu cầu xuất hóa đơn (bắt buộc) *'}
                </label>
                <textarea
                  id="cashier-reason-input"
                  rows={3}
                  value={reasonText}
                  disabled={anyBusy}
                  onChange={(e) => setReasonText(e.target.value)}
                  placeholder="Nhập rõ thông tin sai lệch hoặc lý do từ chối để gửi thông báo & email cho khách..."
                  className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-body text-gray-900 focus:border-primary-600 focus:outline-none"
                />
                {reasonError && (
                  <p role="alert" className="text-caption font-medium text-error-strong">
                    {reasonError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={anyBusy}
                    onClick={() => {
                      setReasonMode(null);
                      setReasonText('');
                      setReasonError(null);
                    }}
                  >
                    Hủy bỏ
                  </Button>
                  <Button
                    size="sm"
                    variant={reasonMode === 'reject' ? 'danger' : 'primary'}
                    loading={needInfoMutation.isPending || rejectMutation.isPending}
                    onClick={handleSubmitReason}
                  >
                    {reasonMode === 'need_info' ? 'Gửi yêu cầu bổ sung' : 'Xác nhận từ chối'}
                  </Button>
                </div>
              </div>
            )}

            {/* Hộp thoại xác nhận trước khi phát hành hóa đơn (Bắt buộc theo mục 9) */}
            {mode === 'cashier' && confirmIssueOpen && (
              <div
                role="alertdialog"
                aria-label="Xác nhận phát hành hóa đơn điện tử VAT"
                className="space-y-3 rounded-lg border-2 border-primary-500 bg-primary-50 p-4"
              >
                <h4 className="text-body font-bold text-gray-900">
                  Xác nhận phát hành hóa đơn điện tử VAT
                </h4>
                <p className="text-body text-gray-700">
                  Xác nhận phát hành hóa đơn điện tử VAT cho <strong>{req.companyName}</strong> (MST:{' '}
                  <strong>{req.taxCode}</strong>) với tổng số tiền thanh toán{' '}
                  <strong className="text-primary-700">{formatVnd(req.totalAmount)}</strong>?
                </p>
                <p className="text-caption text-gray-600">
                  Lưu ý: Hóa đơn sau khi phát hành không thể chỉnh sửa hoặc xóa trực tiếp. Hệ thống sẽ tự động gửi email tới{' '}
                  <strong>{req.email}</strong>.
                </p>
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={processMutation.isPending}
                    onClick={() => setConfirmIssueOpen(false)}
                  >
                    Kiểm tra lại
                  </Button>
                  <Button
                    size="sm"
                    loading={processMutation.isPending}
                    disabled={processMutation.isPending}
                    onClick={() => processMutation.mutate()}
                  >
                    Đồng ý phát hành
                  </Button>
                </div>
              </div>
            )}

            {/* Hộp thoại xác nhận đối soát & retry khi FAILED */}
            {mode === 'cashier' && confirmRetryOpen && (
              <div
                role="alertdialog"
                aria-label="Đối soát nhà cung cấp & Thực hiện lại"
                className="space-y-3 rounded-lg border-2 border-primary-500 bg-primary-50 p-4"
              >
                <h4 className="text-body font-bold text-gray-900">
                  Đối soát nhà cung cấp & Thực hiện lại
                </h4>
                <p className="text-body text-gray-700">
                  Hệ thống sẽ tự động kiểm tra trạng thái mã tham chiếu trên nhà cung cấp hóa đơn trước: nếu hóa đơn đã được cấp số trong lần timeout trước, hệ thống sẽ đồng bộ lại mà không phát hành trùng; nếu chưa có mới thực hiện cấp số mới.
                </p>
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={retryMutation.isPending}
                    onClick={() => setConfirmRetryOpen(false)}
                  >
                    Hủy đối soát
                  </Button>
                  <Button
                    size="sm"
                    loading={retryMutation.isPending}
                    disabled={retryMutation.isPending}
                    onClick={() => retryMutation.mutate()}
                  >
                    Xác nhận đối soát & Phát hành lại
                  </Button>
                </div>
              </div>
            )}

            {/* Lịch sử xử lý */}
            <div className="rounded-lg border border-gray-200 p-3">
              <h4 className="mb-2 text-caption font-semibold uppercase tracking-wide text-gray-500">
                Lịch sử xử lý ({req.histories.length})
              </h4>
              <ul className="space-y-1.5 text-caption text-gray-700">
                {req.histories.map((h) => (
                  <li key={h.id} className="flex items-start gap-2">
                    <Clock className="mt-0.5 size-3.5 shrink-0 text-primary-600" aria-hidden />
                    <span>
                      <strong>{formatInvoiceDateTime(h.createdAt)}</strong> ·{' '}
                      <span className="font-medium">{h.changedBy}</span> ({h.changedByRole ?? 'SYSTEM'}):{' '}
                      {h.previousStatus ? `${h.previousStatus} → ` : ''}
                      <strong>{h.newStatus}</strong>
                      {h.reason ? ` — ${h.reason}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Thanh hành động nghiệp vụ dành riêng cho Thu ngân */}
            {mode === 'cashier' && !reasonMode && !confirmIssueOpen && !confirmRetryOpen && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 pt-3">
                {req.status === 'PENDING' && (
                  <>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={anyBusy}
                      leftIcon={<XCircle className="size-4" aria-hidden />}
                      onClick={() => setReasonMode('reject')}
                    >
                      Từ chối yêu cầu
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={anyBusy}
                      leftIcon={<MessageSquareWarning className="size-4" aria-hidden />}
                      onClick={() => setReasonMode('need_info')}
                    >
                      Yêu cầu bổ sung thông tin
                    </Button>
                    <Button
                      size="sm"
                      disabled={anyBusy}
                      leftIcon={<CheckCircle2 className="size-4" aria-hidden />}
                      onClick={() => setConfirmIssueOpen(true)}
                    >
                      Xác nhận xuất hóa đơn VAT
                    </Button>
                  </>
                )}

                {req.status === 'FAILED' && (
                  <Button
                    size="sm"
                    disabled={anyBusy}
                    leftIcon={<RefreshCw className="size-4" aria-hidden />}
                    onClick={() => setConfirmRetryOpen(true)}
                  >
                    Đối soát & Thực hiện lại
                  </Button>
                )}

                {req.status === 'ISSUED' && (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={resendEmailMutation.isPending}
                    disabled={anyBusy}
                    leftIcon={<Mail className="size-4" aria-hidden />}
                    onClick={() => resendEmailMutation.mutate()}
                  >
                    Gửi lại email hóa đơn
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
