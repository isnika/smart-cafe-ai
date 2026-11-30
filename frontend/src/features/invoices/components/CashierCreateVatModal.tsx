import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { invoiceRequestApi, isApiError } from '@/shared/api';
import type { InvoiceRequestPreview } from '@/shared/api/invoice-request';
import { formatVnd } from '@/shared/lib';
import { Button, Input, Modal } from '@/shared/ui';

export function CashierCreateVatModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [lookupMode, setLookupMode] = useState<'payment' | 'order'>('order');
  const [lookupValue, setLookupValue] = useState('');
  const [preview, setPreview] = useState<InvoiceRequestPreview | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);

  const [companyName, setCompanyName] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [issueImmediately, setIssueImmediately] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleLookup = async () => {
    const id = Number(lookupValue.trim());
    if (!Number.isInteger(id) || id < 1) {
      setLookupError('Vui lòng nhập ID giao dịch hoặc ID đơn hàng là số nguyên dương.');
      return;
    }
    setLookupError(null);
    setLookingUp(true);
    try {
      const res = await invoiceRequestApi.previewInvoiceRequest(
        lookupMode === 'payment' ? { paymentId: id } : { orderId: id },
      );
      setPreview(res);
    } catch (err) {
      setPreview(null);
      setLookupError(isApiError(err) ? err.message : 'Không tìm thấy giao dịch thuộc chi nhánh của bạn.');
    } finally {
      setLookingUp(false);
    }
  };

  const createMutation = useMutation({
    mutationFn: () =>
      invoiceRequestApi.createCashierInvoiceRequest({
        paymentId: preview!.paymentId,
        companyName: companyName.trim(),
        taxCode: taxCode.trim(),
        companyAddress: companyAddress.trim(),
        buyerName: buyerName.trim() || null,
        email: email.trim(),
        phone: phone.trim() || null,
        note: note.trim() || null,
        issueImmediately,
      }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['vat-invoice-requests'] });
      void qc.invalidateQueries({ queryKey: ['vat-invoice-stats'] });
      if (created.status === 'ISSUED') {
        toast.success(`Đã tạo và phát hành hóa đơn VAT số ${created.invoice?.invoiceNumber ?? ''}.`);
      } else {
        toast.success(`Đã tạo yêu cầu VAT #${created.requestCode}.`);
      }
      onClose();
    },
    onError: (err) => {
      toast.error(isApiError(err) ? err.message : 'Không thể tạo yêu cầu xuất hóa đơn VAT.');
    },
  });

  const handleSubmit = () => {
    if (!preview) return;
    const v = invoiceRequestApi.validateVatInvoiceForm({
      companyName,
      taxCode,
      companyAddress,
      email,
      phone,
    });
    setErrors(v);
    if (Object.keys(v).length > 0) return;
    createMutation.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={() => !createMutation.isPending && onClose()}
      title="Tạo yêu cầu hóa đơn VAT cho khách tại quầy"
      size="lg"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <div>
            <label htmlFor="lookup-mode" className="mb-1 block text-caption font-medium text-gray-700">
              Tra cứu theo
            </label>
            <select
              id="lookup-mode"
              value={lookupMode}
              onChange={(e) => setLookupMode(e.target.value as 'payment' | 'order')}
              className="h-10 rounded-md border border-gray-300 bg-white px-3 text-body"
            >
              <option value="order">ID Đơn hàng</option>
              <option value="payment">ID Giao dịch thanh toán</option>
            </select>
          </div>
          <div className="min-w-[180px] flex-1">
            <Input
              label="Mã số (ID)"
              value={lookupValue}
              onChange={(e) => setLookupValue(e.target.value)}
              placeholder="Ví dụ: 14"
            />
          </div>
          <Button
            variant="outline"
            loading={lookingUp}
            leftIcon={<Search className="size-4" aria-hidden />}
            onClick={() => void handleLookup()}
          >
            Kiểm tra giao dịch
          </Button>
        </div>

        {lookupError && (
          <p role="alert" className="rounded-md bg-error-soft p-3 text-body text-error-strong">
            {lookupError}
          </p>
        )}

        {preview && (
          <>
            <div className="rounded-md border border-primary-100 bg-primary-50/40 p-3 text-caption">
              <p className="text-body font-semibold text-gray-900">
                Giao dịch #{preview.paymentId} · Tổng thanh toán: {formatVnd(preview.totalAmount)}
              </p>
              <p className="text-gray-600">
                Trước thuế: {formatVnd(preview.subtotalAmount)} · Thuế GTGT: {formatVnd(preview.taxAmount)} ·{' '}
                {preview.items.length} dòng hàng hóa/dịch vụ
              </p>
              {!preview.canSubmitRequest && preview.eligibilityMessage && (
                <p role="alert" className="mt-1 font-semibold text-error-strong">
                  {preview.eligibilityMessage}
                </p>
              )}
            </div>

            {preview.canSubmitRequest && (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Input
                      label="Tên doanh nghiệp *"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      error={errors.companyName}
                    />
                  </div>
                  <Input
                    label="Mã số thuế *"
                    value={taxCode}
                    onChange={(e) => setTaxCode(e.target.value)}
                    error={errors.taxCode}
                  />
                  <Input
                    label="Email nhận hóa đơn *"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    error={errors.email}
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label="Địa chỉ đăng ký kinh doanh *"
                      value={companyAddress}
                      onChange={(e) => setCompanyAddress(e.target.value)}
                      error={errors.companyAddress}
                    />
                  </div>
                  <Input
                    label="Họ tên người mua"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                  />
                  <Input
                    label="Số điện thoại"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    error={errors.phone}
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label="Ghi chú"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-body font-medium text-gray-800">
                  <input
                    type="checkbox"
                    checked={issueImmediately}
                    onChange={(e) => setIssueImmediately(e.target.checked)}
                    className="size-4 accent-primary-600"
                  />
                  Xác nhận và phát hành hóa đơn VAT ngay sau khi tạo
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" disabled={createMutation.isPending} onClick={onClose}>
                    Đóng
                  </Button>
                  <Button
                    loading={createMutation.isPending}
                    disabled={createMutation.isPending}
                    onClick={handleSubmit}
                  >
                    {issueImmediately ? 'Tạo & Phát hành ngay' : 'Lưu yêu cầu chờ xử lý'}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
