import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Eye, FilePlus2, FileText, RefreshCw } from 'lucide-react';
import { useAuthBranchId } from '@/features/auth/branch-context';
import { CashierCreateVatModal } from '@/features/invoices/components/CashierCreateVatModal';
import { InvoiceRequestDetailModal } from '@/features/invoices/components/InvoiceRequestDetailModal';
import {
  formatInvoiceDateTime,
  INVOICE_EMAIL_STATUS_META,
  INVOICE_REQUEST_STATUS_META,
} from '@/features/invoices/invoice-status-ui';
import { invoiceRequestApi, isApiError } from '@/shared/api';
import type { InvoiceRequestStatus } from '@/shared/api/invoice-request';
import { formatVnd } from '@/shared/lib';
import { Badge, Button, Card, Input, Skeleton } from '@/shared/ui';

const STATUS_OPTIONS: { value: '' | InvoiceRequestStatus; label: string }[] = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'PENDING', label: 'Chờ xử lý (PENDING)' },
  { value: 'NEED_INFORMATION', label: 'Chờ bổ sung TT' },
  { value: 'PROCESSING', label: 'Đang phát hành' },
  { value: 'ISSUED', label: 'Đã phát hành' },
  { value: 'FAILED', label: 'Phát hành thất bại' },
  { value: 'REJECTED', label: 'Đã từ chối' },
  { value: 'CANCELLED', label: 'Đã hủy' },
];

export default function CashierVatInvoicesPage() {
  const branchId = useAuthBranchId();
  const [transactionCode, setTransactionCode] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [status, setStatus] = useState<'' | InvoiceRequestStatus>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const statsQuery = useQuery({
    queryKey: ['vat-invoice-stats', branchId],
    queryFn: ({ signal }) => invoiceRequestApi.getInvoiceStatistics({ branchId, signal }),
  });

  const listQuery = useQuery({
    queryKey: [
      'vat-invoice-requests',
      branchId,
      transactionCode,
      taxCode,
      companyName,
      status,
      fromDate,
      toDate,
      page,
    ],
    queryFn: ({ signal }) =>
      invoiceRequestApi.searchInvoiceRequests({
        branchId,
        transactionCode,
        taxCode,
        companyName,
        status,
        fromDate,
        toDate,
        page,
        size: 10,
        signal,
      }),
    placeholderData: keepPreviousData,
  });

  const stats = statsQuery.data;
  const rows = listQuery.data?.items ?? [];
  const totalPages = listQuery.data?.totalPages ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-caption text-gray-500">Thu ngân · Chi nhánh #{branchId ?? '—'}</p>
          <h1 className="flex items-center gap-2 text-h2 text-gray-900">
            <FileText className="size-6 text-primary-600" aria-hidden />
            Quản lý hóa đơn VAT
            {stats && stats.pendingCount > 0 && (
              <Badge tone="warning">{stats.pendingCount} chờ xử lý</Badge>
            )}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            leftIcon={<RefreshCw className="size-4" aria-hidden />}
            onClick={() => {
              void statsQuery.refetch();
              void listQuery.refetch();
            }}
          >
            Làm mới
          </Button>
          <Button
            leftIcon={<FilePlus2 className="size-4" aria-hidden />}
            onClick={() => setCreateOpen(true)}
          >
            Tạo yêu cầu tại quầy
          </Button>
        </div>
      </div>

      {/* KPI tóm tắt yêu cầu của chi nhánh */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card padding="md" accent="warning">
          <p className="text-caption text-gray-500">Đang chờ xử lý</p>
          <p className="mt-1 text-h2 font-bold text-gray-900">{stats?.pendingCount ?? 0}</p>
        </Card>
        <Card padding="md" accent="info">
          <p className="text-caption text-gray-500">Chờ khách bổ sung TT</p>
          <p className="mt-1 text-h2 font-bold text-gray-900">{stats?.needInfoCount ?? 0}</p>
        </Card>
        <Card padding="md" accent="error">
          <p className="text-caption text-gray-500">Phát hành thất bại</p>
          <p className="mt-1 text-h2 font-bold text-error-strong">{stats?.failedCount ?? 0}</p>
        </Card>
        <Card padding="md" accent="success">
          <p className="text-caption text-gray-500">Đã phát hành thành công</p>
          <p className="mt-1 text-h2 font-bold text-success-strong">{stats?.issuedRequestCount ?? 0}</p>
        </Card>
      </div>

      {/* Bộ lọc tìm kiếm */}
      <Card padding="md">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Mã giao dịch / Mã yêu cầu"
            value={transactionCode}
            onChange={(e) => {
              setTransactionCode(e.target.value);
              setPage(1);
            }}
            placeholder="VD: 14, TXN-..., IR-..."
          />
          <Input
            label="Mã số thuế"
            value={taxCode}
            onChange={(e) => {
              setTaxCode(e.target.value);
              setPage(1);
            }}
            placeholder="VD: 0312345678"
          />
          <Input
            label="Tên doanh nghiệp"
            value={companyName}
            onChange={(e) => {
              setCompanyName(e.target.value);
              setPage(1);
            }}
            placeholder="Nhập tên công ty..."
          />
          <div>
            <label htmlFor="cashier-status-filter" className="mb-1 block text-caption font-medium text-gray-700">
              Trạng thái yêu cầu
            </label>
            <select
              id="cashier-status-filter"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as '' | InvoiceRequestStatus);
                setPage(1);
              }}
              className="h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-body text-gray-900 focus:border-primary-600 focus:outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <Input
            label="Từ ngày"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="Đến ngày"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Danh sách yêu cầu */}
      <Card padding="none">
        {listQuery.isPending && (
          <div className="space-y-3 p-4" aria-busy>
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        )}

        {listQuery.isError && (
          <div role="alert" className="p-6 text-center text-body text-error-strong">
            {isApiError(listQuery.error)
              ? listQuery.error.message
              : 'Không thể tải danh sách yêu cầu xuất hóa đơn VAT.'}
          </div>
        )}

        {!listQuery.isPending && !listQuery.isError && rows.length === 0 && (
          <div className="p-10 text-center text-body text-gray-500">
            Chưa có yêu cầu xuất hóa đơn VAT nào khớp với bộ lọc hiện tại.
          </div>
        )}

        {!listQuery.isPending && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-body">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-caption font-semibold text-gray-600">
                  <th className="px-4 py-3">Mã yêu cầu</th>
                  <th className="px-4 py-3">Giao dịch</th>
                  <th className="px-4 py-3">Doanh nghiệp & MST</th>
                  <th className="px-4 py-3 text-right">Tổng tiền</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Thời gian gửi</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">{r.requestCode}</td>
                    <td className="px-4 py-3 text-caption text-gray-700">
                      #{r.paymentId}
                      {r.paymentMethod ? ` (${r.paymentMethod})` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">{r.companyName}</p>
                      <p className="font-mono text-caption text-gray-500">MST: {r.taxCode}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-primary-700">
                      {formatVnd(r.totalAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={INVOICE_REQUEST_STATUS_META[r.status].tone}>
                        {INVOICE_REQUEST_STATUS_META[r.status].label}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={INVOICE_EMAIL_STATUS_META[r.emailStatus].tone}>
                        {INVOICE_EMAIL_STATUS_META[r.emailStatus].label}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-caption text-gray-600">
                      {formatInvoiceDateTime(r.requestedAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<Eye className="size-4" aria-hidden />}
                        onClick={() => setSelectedId(r.id)}
                      >
                        Chi tiết / Xử lý
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-caption text-gray-600">
            <span>
              Trang {page} / {totalPages} ({listQuery.data?.totalItems ?? 0} yêu cầu)
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Trang trước
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Trang sau
              </Button>
            </div>
          </div>
        )}
      </Card>

      <InvoiceRequestDetailModal
        requestId={selectedId}
        open={selectedId !== null}
        onClose={() => setSelectedId(null)}
        mode="cashier"
      />

      <CashierCreateVatModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
