import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileCode2,
  FileText,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuthStore } from '@/features/auth/store';
import {
  formatInvoiceDateTime,
  INVOICE_EMAIL_STATUS_META,
  INVOICE_REQUEST_STATUS_META,
} from '@/features/invoices/invoice-status-ui';
import { invoiceRequestApi, isApiError } from '@/shared/api';
import type {
  InvoiceRequestDetail,
  SupplementInvoiceRequestInput,
} from '@/shared/api/invoice-request';
import { formatVnd } from '@/shared/lib';
import type { DeliveryInfoSnapshot, InvoiceDetail, OrderDetail } from '@/shared/types';
import { Badge, Button, Input, Modal, Skeleton } from '@/shared/ui';
import { OrderDeliveryInfo } from '@/features/orders/components/OrderDeliveryInfo';
import { deliveryInfoFromOrder } from '@/features/orders/components/deliveryInfo';

export const customerOrderInvoiceKey = (targetKey: string | number) =>
  ['customer', 'vat-invoice-preview', String(targetKey)] as const;

export interface VatInvoiceRequestWidgetProps {
  paymentId?: number | null;
  orderId?: number | null;
  sessionCode?: string | null;
  defaultBuyerName?: string | null;
  defaultEmail?: string | null;
  defaultPhone?: string | null;
  defaultAddress?: string | null;
  deliveryInfo?: DeliveryInfoSnapshot | null;
  autoExpand?: boolean;
}

export function VatInvoiceRequestWidget({
  paymentId = null,
  orderId = null,
  sessionCode = null,
  defaultBuyerName = '',
  defaultEmail = '',
  defaultPhone = '',
  defaultAddress = '',
  deliveryInfo = null,
  autoExpand = false,
}: VatInvoiceRequestWidgetProps) {
  const location = useLocation();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);

  const [expanded, setExpanded] = useState(() => autoExpand || location.hash === '#invoice');
  const [showForm, setShowForm] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);

  const [companyName, setCompanyName] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [companyAddress, setCompanyAddress] = useState(() => defaultAddress ?? '');
  const [buyerName, setBuyerName] = useState(() => user?.fullName ?? defaultBuyerName ?? '');
  const [email, setEmail] = useState(() => user?.email ?? defaultEmail ?? '');
  const [phone, setPhone] = useState(() => user?.phone ?? defaultPhone ?? '');
  const [note, setNote] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [downloadingFormat, setDownloadingFormat] = useState<'pdf' | 'xml' | null>(null);

  useEffect(() => {
    if (location.hash === '#invoice' || autoExpand) {
      setExpanded(true);
    }
  }, [location.hash, autoExpand]);

  const queryIdentity = paymentId ? `pay-${paymentId}` : `ord-${orderId}`;
  const previewQuery = useQuery({
    queryKey: customerOrderInvoiceKey(queryIdentity),
    enabled: expanded && (Boolean(paymentId) || Boolean(orderId)),
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      invoiceRequestApi.previewInvoiceRequest(
        { paymentId, orderId },
        { sessionCode, paymentId, orderId, signal },
      ),
  });

  const activeReq: InvoiceRequestDetail | null = previewQuery.data?.activeRequest ?? null;

  // Điền sẵn thông tin cũ khi khách cần bổ sung thông tin (NEED_INFORMATION)
  useEffect(() => {
    if (activeReq && activeReq.status === 'NEED_INFORMATION') {
      setCompanyName(activeReq.companyName);
      setTaxCode(activeReq.taxCode);
      setCompanyAddress(activeReq.companyAddress);
      setBuyerName(activeReq.buyerName ?? '');
      setEmail(activeReq.email);
      setPhone(activeReq.phone ?? '');
      setNote(activeReq.note ?? '');
      setShowForm(true);
    }
  }, [activeReq]);

  const submitMutation = useMutation({
    mutationFn: () =>
      invoiceRequestApi.submitInvoiceRequest(
        {
          ...(paymentId ? { paymentId } : {}),
          ...(orderId ? { orderId } : {}),
          companyName: companyName.trim(),
          taxCode: taxCode.trim(),
          companyAddress: companyAddress.trim(),
          buyerName: buyerName.trim() || null,
          email: email.trim(),
          phone: phone.trim() || null,
          note: note.trim() || null,
        },
        { sessionCode, paymentId, orderId },
      ),
    onSuccess: () => {
      toast.success('Đã gửi yêu cầu xuất hóa đơn VAT tới thu ngân chi nhánh.');
      setShowForm(false);
      setFieldErrors({});
      void qc.invalidateQueries({ queryKey: customerOrderInvoiceKey(queryIdentity) });
    },
    onError: (err) => {
      toast.error(isApiError(err) ? err.message : 'Không thể gửi yêu cầu xuất hóa đơn VAT.');
    },
  });

  const supplementMutation = useMutation({
    mutationFn: (payload: SupplementInvoiceRequestInput) =>
      invoiceRequestApi.supplementInvoiceRequest(activeReq!.id, payload, {
        sessionCode,
        paymentId: activeReq!.paymentId,
        orderId,
      }),
    onSuccess: () => {
      toast.success('Đã cập nhật thông tin bổ sung và gửi lại cho thu ngân.');
      setFieldErrors({});
      void qc.invalidateQueries({ queryKey: customerOrderInvoiceKey(queryIdentity) });
    },
    onError: (err) => {
      toast.error(isApiError(err) ? err.message : 'Không thể cập nhật thông tin yêu cầu.');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      invoiceRequestApi.cancelInvoiceRequest(
        activeReq!.id,
        'Khách hàng chủ động hủy yêu cầu xuất hóa đơn',
        { sessionCode, paymentId: activeReq!.paymentId, orderId },
      ),
    onSuccess: () => {
      toast.success('Đã hủy yêu cầu xuất hóa đơn VAT.');
      setCancelModalOpen(false);
      void qc.invalidateQueries({ queryKey: customerOrderInvoiceKey(queryIdentity) });
    },
    onError: (err) => {
      toast.error(isApiError(err) ? err.message : 'Không thể hủy yêu cầu lúc này.');
    },
  });

  const handleSubmitOrSupplement = () => {
    const errs = invoiceRequestApi.validateVatInvoiceForm({
      companyName,
      taxCode,
      companyAddress,
      email,
      phone,
    });
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (activeReq && activeReq.status === 'NEED_INFORMATION') {
      supplementMutation.mutate({
        companyName: companyName.trim(),
        taxCode: taxCode.trim(),
        companyAddress: companyAddress.trim(),
        buyerName: buyerName.trim() || null,
        email: email.trim(),
        phone: phone.trim() || null,
        note: note.trim() || null,
        version: activeReq.version,
      });
    } else {
      submitMutation.mutate();
    }
  };

  const handleDownload = async (inv: InvoiceDetail, format: 'pdf' | 'xml') => {
    setDownloadingFormat(format);
    try {
      const blob = await invoiceRequestApi.downloadInvoiceFile(inv.id, format, {
        lookupCode: inv.lookupCode,
        sessionCode,
        paymentId: previewQuery.data?.paymentId ?? paymentId,
        orderId,
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `invoice_${inv.invoiceNumber ?? inv.id}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Không thể tải file ${format.toUpperCase()}.`);
    } finally {
      setDownloadingFormat(null);
    }
  };

  const preview = previewQuery.data;
  const issuedInvoice: InvoiceDetail | null =
    activeReq?.invoice ??
    (preview?.existingInvoice?.buyerTaxCode ? preview.existingInvoice : null);

  const isSubmitting = submitMutation.isPending || supplementMutation.isPending;

  return (
    <section
      id="invoice"
      aria-labelledby="order-invoice-title"
      className="rounded-lg border border-primary-100 bg-white p-4 text-left shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="order-invoice-title" className="flex items-center gap-2 text-body-lg font-semibold text-gray-900">
            <FileText className="size-5 text-primary-600" aria-hidden />
            Hóa đơn điện tử VAT
          </h2>
          {!expanded && (
            <p className="mt-0.5 text-caption text-gray-600">
              Yêu cầu xuất hóa đơn GTGT cho doanh nghiệp, theo dõi tiến độ xử lý và tải PDF/XML.
            </p>
          )}
        </div>
        {!expanded ? (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<FileText className="size-4" aria-hidden />}
            onClick={() => setExpanded(true)}
          >
            Yêu cầu xuất hóa đơn VAT
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<RefreshCw className="size-4" aria-hidden />}
            onClick={() => void previewQuery.refetch()}
            disabled={previewQuery.isFetching}
          >
            Làm mới
          </Button>
        )}
      </div>

      {expanded && (
        <div className="mt-3 space-y-4 border-t border-gray-100 pt-3">
          {previewQuery.isPending && (
            <div className="space-y-2" aria-busy aria-label="Đang tải thông tin giao dịch xuất hóa đơn">
              <Skeleton className="h-8" />
              <Skeleton className="h-24" />
            </div>
          )}

          {previewQuery.isError && (
            <div role="alert" className="rounded-md border border-error/30 bg-error-soft p-3 text-body text-error-strong">
              <p>
                {isApiError(previewQuery.error)
                  ? previewQuery.error.message
                  : 'Không kiểm tra được dữ liệu giao dịch để xuất hóa đơn.'}
              </p>
              <Button
                className="mt-2"
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw className="size-4" aria-hidden />}
                onClick={() => void previewQuery.refetch()}
              >
                Thử lại
              </Button>
            </div>
          )}

          {preview && (
            <>
              {/* Bảng chi tiết sản phẩm & thuế suất lấy từ Backend (Khách không được chỉnh sửa số tiền) */}
              <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-gray-600">
                  <span>
                    Giao dịch <strong>#{preview.paymentId}</strong>
                    {preview.orderCodes.length > 0 ? ` · Đơn ${preview.orderCodes.map((c) => `#${c}`).join(', ')}` : ''}
                  </span>
                  <span>{preview.branchName}</span>
                </div>

                <OrderDeliveryInfo
                  info={deliveryInfo ?? { fulfillmentType: null }}
                  title="Thông tin giao hàng"
                  className="mt-3"
                />

                {preview.items.length > 0 && (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-caption">
                      <thead>
                        <tr className="border-b border-gray-200 text-gray-500">
                          <th className="py-1.5 pr-2">Sản phẩm / Dịch vụ</th>
                          <th className="px-2 py-1.5 text-right">SL</th>
                          <th className="px-2 py-1.5 text-right">Trước thuế</th>
                          <th className="px-2 py-1.5 text-center">Thuế suất</th>
                          <th className="px-2 py-1.5 text-right">Tiền thuế</th>
                          <th className="py-1.5 pl-2 text-right">Thành tiền</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 text-gray-800">
                        {preview.items.map((it) => (
                          <tr key={it.lineNo}>
                            <td className="py-1.5 pr-2 font-medium">{it.description}</td>
                            <td className="px-2 py-1.5 text-right">{it.quantity}</td>
                            <td className="px-2 py-1.5 text-right">{formatVnd(it.subtotalAmount)}</td>
                            <td className="px-2 py-1.5 text-center">{it.vatRate}%</td>
                            <td className="px-2 py-1.5 text-right">{formatVnd(it.vatAmount)}</td>
                            <td className="py-1.5 pl-2 text-right font-medium">{formatVnd(it.totalAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-2 text-caption">
                  <span className="text-gray-600">
                    Trước thuế: <strong>{formatVnd(preview.subtotalAmount)}</strong> · Thuế GTGT:{' '}
                    <strong>{formatVnd(preview.taxAmount)}</strong>
                  </span>
                  <span className="text-body font-semibold text-primary-700">
                    Tổng tiền xuất HĐ: {formatVnd(preview.totalAmount)}
                  </span>
                </div>
              </div>

              {/* Khối theo dõi trạng thái yêu cầu đang hoạt động */}
              {activeReq && (
                <div className="space-y-3 rounded-lg border border-primary-200 bg-primary-50/40 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-body font-semibold text-gray-900">
                        Yêu cầu #{activeReq.requestCode}
                      </p>
                      <p className="text-caption text-gray-600">
                        Gửi lúc {formatInvoiceDateTime(activeReq.requestedAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={INVOICE_REQUEST_STATUS_META[activeReq.status].tone}>
                        {INVOICE_REQUEST_STATUS_META[activeReq.status].label}
                      </Badge>
                      {activeReq.status === 'ISSUED' && (
                        <Badge tone={INVOICE_EMAIL_STATUS_META[activeReq.emailStatus].tone}>
                          {INVOICE_EMAIL_STATUS_META[activeReq.emailStatus].label}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <p className="text-caption text-gray-700">
                    {INVOICE_REQUEST_STATUS_META[activeReq.status].description}
                  </p>

                  {activeReq.status === 'NEED_INFORMATION' && activeReq.informationRequiredReason && (
                    <div role="alert" className="flex items-start gap-2 rounded-md border border-warning bg-warning-soft p-3 text-body text-warning-strong">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <div>
                        <p className="font-semibold">Thu ngân yêu cầu bổ sung thông tin:</p>
                        <p className="mt-0.5">{activeReq.informationRequiredReason}</p>
                      </div>
                    </div>
                  )}

                  <dl className="grid gap-1.5 rounded-md bg-white p-3 text-caption sm:grid-cols-2">
                    <div>
                      <dt className="text-gray-500">Doanh nghiệp</dt>
                      <dd className="font-medium text-gray-900">{activeReq.companyName}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-500">Mã số thuế</dt>
                      <dd className="font-medium text-gray-900">{activeReq.taxCode}</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-gray-500">Địa chỉ ĐKKD</dt>
                      <dd className="text-gray-900">{activeReq.companyAddress}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-500">Email nhận HĐ</dt>
                      <dd className="text-gray-900">{activeReq.email}</dd>
                    </div>
                    {activeReq.buyerName && (
                      <div>
                        <dt className="text-gray-500">Người mua</dt>
                        <dd className="text-gray-900">{activeReq.buyerName}</dd>
                      </div>
                    )}
                  </dl>

                  {/* Lịch sử xử lý */}
                  {activeReq.histories.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-caption font-semibold text-gray-700">Lịch sử xử lý</p>
                      <ul className="space-y-1 text-caption text-gray-600">
                        {activeReq.histories.map((h) => (
                          <li key={h.id} className="flex items-start gap-2">
                            <Clock className="mt-0.5 size-3.5 shrink-0 text-primary-600" aria-hidden />
                            <span>
                              <strong>{formatInvoiceDateTime(h.createdAt)}</strong>:{' '}
                              {INVOICE_REQUEST_STATUS_META[h.newStatus]?.label ?? h.newStatus}
                              {h.reason ? ` — ${h.reason}` : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(activeReq.status === 'PENDING' || activeReq.status === 'NEED_INFORMATION') && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<XCircle className="size-4" aria-hidden />}
                        disabled={cancelMutation.isPending}
                        onClick={() => setCancelModalOpen(true)}
                      >
                        Hủy yêu cầu
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Hiển thị hóa đơn VAT đã phát hành & tải PDF / XML */}
              {issuedInvoice && issuedInvoice.status === 'Issued' && (
                <div className="space-y-3 rounded-lg border border-success/40 bg-success-soft/30 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-5 text-success-strong" aria-hidden />
                      <div>
                        <p className="font-semibold text-gray-900">
                          Số hóa đơn: {issuedInvoice.invoiceNumber ?? `#${issuedInvoice.id}`}
                        </p>
                        <p className="text-caption text-gray-600">
                          Mẫu {issuedInvoice.templateCode ?? '1/001'} · Ký hiệu {issuedInvoice.symbol ?? '1C26TAA'}
                          {issuedInvoice.lookupCode ? ` · Mã tra cứu: ${issuedInvoice.lookupCode}` : ''}
                        </p>
                      </div>
                    </div>
                    <Badge tone="warning">HĐ mô phỏng kiểm thử</Badge>
                  </div>

                  <p className="rounded bg-warning-soft px-2.5 py-1.5 text-caption font-medium text-warning-strong">
                    HÓA ĐƠN MÔ PHỎNG – KHÔNG CÓ GIÁ TRỊ PHÁP LÝ (Phục vụ kiểm thử tích hợp hệ thống)
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      loading={downloadingFormat === 'pdf'}
                      disabled={downloadingFormat !== null}
                      leftIcon={<Download className="size-4" aria-hidden />}
                      onClick={() => void handleDownload(issuedInvoice, 'pdf')}
                    >
                      Tải hóa đơn PDF
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      loading={downloadingFormat === 'xml'}
                      disabled={downloadingFormat !== null}
                      leftIcon={<FileCode2 className="size-4" aria-hidden />}
                      onClick={() => void handleDownload(issuedInvoice, 'xml')}
                    >
                      Tải hóa đơn XML
                    </Button>
                  </div>
                </div>
              )}

              {/* Nút mở form hoặc Form gửi yêu cầu / bổ sung thông tin */}
              {(preview.canSubmitRequest || activeReq?.status === 'NEED_INFORMATION') && (
                <>
                  {!showForm && activeReq?.status !== 'NEED_INFORMATION' ? (
                    <Button
                      leftIcon={<Send className="size-4" aria-hidden />}
                      onClick={() => setShowForm(true)}
                    >
                      Yêu cầu xuất hóa đơn VAT
                    </Button>
                  ) : (
                    <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-3.5">
                      <h3 className="text-body font-semibold text-gray-900">
                        {activeReq?.status === 'NEED_INFORMATION'
                          ? 'Bổ sung thông tin xuất hóa đơn VAT'
                          : 'Thông tin xuất hóa đơn điện tử VAT'}
                      </h3>
                      <p className="text-caption text-gray-600">
                        Số tiền xuất hóa đơn được cố định theo giao dịch đã thanh toán ({formatVnd(preview.totalAmount)}).
                      </p>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <Input
                            label="Tên doanh nghiệp *"
                            value={companyName}
                            disabled={isSubmitting}
                            onChange={(e) => setCompanyName(e.target.value)}
                            placeholder="CÔNG TY TNHH ..."
                            error={fieldErrors.companyName}
                          />
                        </div>
                        <Input
                          label="Mã số thuế *"
                          value={taxCode}
                          disabled={isSubmitting}
                          onChange={(e) => setTaxCode(e.target.value)}
                          placeholder="Ví dụ: 0312345678"
                          error={fieldErrors.taxCode}
                        />
                        <Input
                          label="Email nhận hóa đơn *"
                          type="email"
                          value={email}
                          disabled={isSubmitting}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="ketoan@doanhnghiep.vn"
                          error={fieldErrors.email}
                        />
                        <div className="sm:col-span-2">
                          <Input
                            label="Địa chỉ đăng ký kinh doanh *"
                            value={companyAddress}
                            disabled={isSubmitting}
                            onChange={(e) => setCompanyAddress(e.target.value)}
                            placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
                            error={fieldErrors.companyAddress}
                          />
                        </div>
                        <Input
                          label="Họ và tên người mua (không bắt buộc)"
                          value={buyerName}
                          disabled={isSubmitting}
                          onChange={(e) => setBuyerName(e.target.value)}
                          placeholder="Nguyễn Văn A"
                        />
                        <Input
                          label="Số điện thoại (không bắt buộc)"
                          value={phone}
                          disabled={isSubmitting}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0909123456"
                          error={fieldErrors.phone}
                        />
                        <div className="sm:col-span-2">
                          <label htmlFor="vat-req-note" className="mb-1 block text-caption font-medium text-gray-700">
                            Ghi chú (không bắt buộc)
                          </label>
                          <textarea
                            id="vat-req-note"
                            rows={2}
                            value={note}
                            disabled={isSubmitting}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Ghi chú thêm cho thu ngân nếu có..."
                            className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-body text-gray-900 placeholder:text-gray-400 focus:border-primary-600 focus:outline-none disabled:bg-gray-100"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 pt-1">
                        {activeReq?.status !== 'NEED_INFORMATION' && (
                          <Button
                            variant="outline"
                            disabled={isSubmitting}
                            onClick={() => {
                              setShowForm(false);
                              setFieldErrors({});
                            }}
                          >
                            Đóng
                          </Button>
                        )}
                        <Button
                          loading={isSubmitting}
                          disabled={isSubmitting}
                          leftIcon={<Send className="size-4" aria-hidden />}
                          onClick={handleSubmitOrSupplement}
                        >
                          {activeReq?.status === 'NEED_INFORMATION'
                            ? 'Gửi lại thông tin bổ sung'
                            : 'Gửi yêu cầu xuất hóa đơn VAT'}
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {!preview.canSubmitRequest && !activeReq && !issuedInvoice && preview.eligibilityMessage && (
                <p className="rounded-md bg-gray-100 p-3 text-caption text-gray-700">
                  {preview.eligibilityMessage}
                </p>
              )}
            </>
          )}
        </div>
      )}

      <Modal
        open={cancelModalOpen}
        onClose={() => !cancelMutation.isPending && setCancelModalOpen(false)}
        title="Xác nhận hủy yêu cầu xuất hóa đơn"
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={cancelMutation.isPending}
              onClick={() => setCancelModalOpen(false)}
            >
              Giữ yêu cầu
            </Button>
            <Button
              variant="danger"
              loading={cancelMutation.isPending}
              onClick={() => cancelMutation.mutate()}
            >
              Xác nhận hủy
            </Button>
          </>
        }
      >
        <p className="text-body text-gray-700">
          Bạn có chắc chắn muốn hủy yêu cầu xuất hóa đơn VAT{' '}
          <strong>#{activeReq?.requestCode}</strong>? Sau khi hủy, bạn vẫn có thể gửi lại yêu cầu mới nếu cần.
        </p>
      </Modal>
    </section>
  );
}

export function CustomerOrderInvoiceSection({ order }: { order: OrderDetail }) {
  return (
    <VatInvoiceRequestWidget
      orderId={order.id}
      defaultBuyerName={order.deliveryName}
      defaultPhone={order.deliveryPhone}
      defaultAddress={order.deliveryAddress}
      deliveryInfo={deliveryInfoFromOrder(order)}
    />
  );
}
