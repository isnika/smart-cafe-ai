import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileCode2,
  FileText,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuthBranchId } from '@/features/auth/branch-context';
import { InvoiceRequestDetailModal } from '@/features/invoices/components/InvoiceRequestDetailModal';
import {
  formatInvoiceDateTime,
  INVOICE_EMAIL_STATUS_META,
  INVOICE_REQUEST_STATUS_META,
} from '@/features/invoices/invoice-status-ui';
import { invoiceRequestApi, isApiError } from '@/shared/api';
import { listAdminBranches } from '@/shared/api/admin';
import type {
  InvoiceProviderConfigItem,
  InvoiceRequestStatus,
  MockProviderMode,
} from '@/shared/api/invoice-request';
import { formatVnd } from '@/shared/lib';
import { Badge, Button, Card, Input, Skeleton } from '@/shared/ui';

type PageRole = 'manager' | 'admin';
type TabKey = 'requests' | 'failed' | 'invoices' | 'statistics' | 'providers';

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

const MOCK_MODE_OPTIONS: { value: MockProviderMode; label: string }[] = [
  { value: 'SUCCESS', label: 'SUCCESS — Phát hành thành công' },
  { value: 'FAIL', label: 'FAIL — Mô phỏng nhà cung cấp từ chối' },
  { value: 'TIMEOUT_WITHOUT_ISSUE', label: 'TIMEOUT_WITHOUT_ISSUE — Timeout chưa cấp số' },
  { value: 'TIMEOUT_ALREADY_ISSUED', label: 'TIMEOUT_ALREADY_ISSUED — Timeout sau khi đã cấp số (đối soát)' },
];

function ProviderConfigEditorCard({ provider }: { provider: InvoiceProviderConfigItem }) {
  const qc = useQueryClient();
  const [sellerName, setSellerName] = useState(provider.sellerName);
  const [sellerTaxCode, setSellerTaxCode] = useState(provider.sellerTaxCode);
  const [sellerAddress, setSellerAddress] = useState(provider.sellerAddress);
  const [invoiceSymbol, setInvoiceSymbol] = useState(provider.invoiceSymbol);
  const [templateCode, setTemplateCode] = useState(provider.templateCode);
  const [mockMode, setMockMode] = useState<MockProviderMode>(provider.mockMode);
  const [enabled, setEnabled] = useState<boolean>(provider.enabled);

  useEffect(() => {
    setSellerName(provider.sellerName);
    setSellerTaxCode(provider.sellerTaxCode);
    setSellerAddress(provider.sellerAddress);
    setInvoiceSymbol(provider.invoiceSymbol);
    setTemplateCode(provider.templateCode);
    setMockMode(provider.mockMode);
    setEnabled(provider.enabled);
  }, [provider]);

  const saveMutation = useMutation({
    mutationFn: (makeDefault: boolean) =>
      invoiceRequestApi.updateInvoiceProvider(provider.providerCode, {
        enabled,
        ...(makeDefault ? { isActiveDefault: true } : {}),
        sellerName,
        sellerTaxCode,
        sellerAddress,
        invoiceSymbol,
        templateCode,
        ...(provider.providerCode === 'MOCK' ? { mockMode } : {}),
      }),
    onSuccess: () => {
      toast.success(`Đã lưu cấu hình nhà cung cấp ${provider.providerName}.`);
      void qc.invalidateQueries({ queryKey: ['vat-invoice-providers'] });
    },
    onError: (err) => {
      toast.error(isApiError(err) ? err.message : 'Không thể cập nhật cấu hình nhà cung cấp.');
    },
  });

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-body font-bold text-gray-900">{provider.providerName}</h3>
            <Badge tone="neutral">{provider.providerCode}</Badge>
            {provider.isActiveDefault && <Badge tone="success">Đang dùng mặc định</Badge>}
            <Badge tone={provider.credentialsConfigured ? 'info' : 'warning'}>
              {provider.credentialsConfigured ? 'Đã cấu hình Env Credentials' : 'Chưa cấu hình Env Credentials'}
            </Badge>
          </div>
          <p className="mt-1 text-caption text-gray-500">
            Cập nhật gần nhất: {formatInvoiceDateTime(provider.updatedAt)} {provider.updatedBy ? `bởi ${provider.updatedBy}` : ''}
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-body-sm font-medium text-gray-700">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="size-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
          />
          Kích hoạt kết nối
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          label="Tên đơn vị bán (Seller)"
          value={sellerName}
          onChange={(e) => setSellerName(e.target.value)}
        />
        <Input
          label="Mã số thuế đơn vị bán"
          value={sellerTaxCode}
          onChange={(e) => setSellerTaxCode(e.target.value)}
        />
        <Input
          label="Địa chỉ đơn vị bán"
          value={sellerAddress}
          onChange={(e) => setSellerAddress(e.target.value)}
        />
        <Input
          label="Ký hiệu hóa đơn (Symbol)"
          value={invoiceSymbol}
          onChange={(e) => setInvoiceSymbol(e.target.value)}
        />
        <Input
          label="Mẫu số hóa đơn (Template)"
          value={templateCode}
          onChange={(e) => setTemplateCode(e.target.value)}
        />
        {provider.providerCode === 'MOCK' && (
          <div>
            <label
              htmlFor={`mock-mode-${provider.providerCode}`}
              className="mb-1.5 block text-body-sm font-medium text-gray-800"
            >
              Chế độ mô phỏng (Mock Mode)
            </label>
            <select
              id={`mock-mode-${provider.providerCode}`}
              value={mockMode}
              onChange={(e) => setMockMode(e.target.value as MockProviderMode)}
              className="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-body text-gray-900 focus:border-primary-500 focus:outline-none"
            >
              {MOCK_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-3">
        {!provider.isActiveDefault && (
          <Button
            variant="outline"
            size="sm"
            loading={saveMutation.isPending}
            disabled={!provider.credentialsConfigured}
            onClick={() => saveMutation.mutate(true)}
          >
            Đặt làm nhà cung cấp mặc định
          </Button>
        )}
        <Button
          size="sm"
          loading={saveMutation.isPending}
          onClick={() => saveMutation.mutate(false)}
        >
          Lưu cấu hình {provider.providerCode}
        </Button>
      </div>
    </Card>
  );
}

function SharedVatInvoicesOversightPage({ role }: { role: PageRole }) {
  const isAdmin = role === 'admin';
  const managerBranchId = useAuthBranchId();

  const [activeTab, setActiveTab] = useState<TabKey>('requests');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');
  const [transactionCode, setTransactionCode] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [invoiceKeyword, setInvoiceKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | InvoiceRequestStatus>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reqPage, setReqPage] = useState(1);
  const [invPage, setInvPage] = useState(1);
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const effectiveBranchId: number | null = isAdmin
    ? selectedBranch === 'all' || selectedBranch === ''
      ? null
      : Number(selectedBranch)
    : managerBranchId;

  const branchesQuery = useQuery({
    queryKey: ['admin', 'branches'],
    enabled: isAdmin,
    queryFn: ({ signal }) => listAdminBranches(signal),
  });

  const statsQuery = useQuery({
    queryKey: ['vat-invoice-stats', role, effectiveBranchId, fromDate, toDate],
    queryFn: ({ signal }) =>
      invoiceRequestApi.getInvoiceStatistics({
        branchId: effectiveBranchId,
        fromDate,
        toDate,
        signal,
      }),
  });

  const effectiveStatus: '' | InvoiceRequestStatus =
    activeTab === 'failed' ? 'FAILED' : statusFilter;

  const requestsQuery = useQuery({
    queryKey: [
      'vat-invoice-requests',
      role,
      effectiveBranchId,
      transactionCode,
      taxCode,
      companyName,
      effectiveStatus,
      fromDate,
      toDate,
      reqPage,
    ],
    enabled: activeTab === 'requests' || activeTab === 'failed',
    queryFn: ({ signal }) =>
      invoiceRequestApi.searchInvoiceRequests({
        branchId: effectiveBranchId,
        transactionCode,
        taxCode,
        companyName,
        status: effectiveStatus,
        fromDate,
        toDate,
        page: reqPage,
        size: 10,
        signal,
      }),
    placeholderData: keepPreviousData,
  });

  const invoicesQuery = useQuery({
    queryKey: [
      'vat-issued-invoices',
      role,
      effectiveBranchId,
      invoiceKeyword,
      fromDate,
      toDate,
      invPage,
    ],
    enabled: activeTab === 'invoices',
    queryFn: ({ signal }) =>
      invoiceRequestApi.searchIssuedInvoices({
        branchId: effectiveBranchId,
        q: invoiceKeyword,
        fromDate,
        toDate,
        page: invPage,
        size: 10,
        signal,
      }),
    placeholderData: keepPreviousData,
  });

  const providersQuery = useQuery({
    queryKey: ['vat-invoice-providers'],
    enabled: isAdmin && activeTab === 'providers',
    queryFn: ({ signal }) => invoiceRequestApi.listInvoiceProviders(signal),
  });

  const handleDownloadIssued = async (
    invoiceId: number,
    invoiceNumber: string | null | undefined,
    lookupCode: string | null | undefined,
    format: 'pdf' | 'xml',
  ) => {
    const key = `${invoiceId}-${format}`;
    setDownloadingKey(key);
    try {
      const blob = await invoiceRequestApi.downloadInvoiceFile(invoiceId, format, { lookupCode });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `hoa-don-vat-${invoiceNumber ?? invoiceId}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      toast.success(`Đã tải file ${format.toUpperCase()} hóa đơn #${invoiceNumber ?? invoiceId}.`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : `Không thể tải file ${format.toUpperCase()}.`);
    } finally {
      setDownloadingKey(null);
    }
  };

  const stats = statsQuery.data;
  const reqRows = requestsQuery.data?.items ?? [];
  const reqTotalPages = requestsQuery.data?.totalPages ?? 0;
  const invRows = invoicesQuery.data?.items ?? [];
  const invTotalPages = invoicesQuery.data?.totalPages ?? 0;

  const branchOptions = (() => {
    const map = new Map<number, string>();
    for (const b of branchesQuery.data ?? []) {
      map.set(b.id, b.name);
    }
    for (const b of stats?.branchStats ?? []) {
      if (!map.has(b.branchId)) {
        map.set(b.branchId, b.branchName);
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a - b)
      .map(([id, name]) => ({ id, name }));
  })();

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-caption text-gray-500">
            {isAdmin
              ? 'Quản trị hệ thống · Giám sát Hóa đơn điện tử VAT'
              : `Quản lý chi nhánh · Chi nhánh #${managerBranchId ?? '—'}`}
          </p>
          <h1 className="flex items-center gap-2 text-h2 text-gray-900">
            <FileText className="size-6 text-primary-600" aria-hidden />
            {isAdmin ? 'Quản lý hóa đơn VAT toàn hệ thống' : 'Quản lý hóa đơn VAT chi nhánh'}
            {stats && stats.failedCount > 0 && (
              <Badge tone="error">{stats.failedCount} lỗi phát hành</Badge>
            )}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <div className="flex items-center gap-2">
              <Building2 className="size-4 text-gray-500" aria-hidden />
              <select
                aria-label="Lọc chi nhánh"
                value={selectedBranch}
                onChange={(e) => {
                  setSelectedBranch(e.target.value);
                  setReqPage(1);
                  setInvPage(1);
                }}
                className="h-10 rounded-md border border-gray-300 bg-white px-3 text-body-sm text-gray-900 focus:border-primary-500 focus:outline-none"
              >
                <option value="all">Tất cả chi nhánh</option>
                {branchOptions.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name} (#{b.id})
                  </option>
                ))}
              </select>
            </div>
          )}
          <Button
            variant="outline"
            leftIcon={<RefreshCw className="size-4" aria-hidden />}
            onClick={() => {
              void statsQuery.refetch();
              void requestsQuery.refetch();
              void invoicesQuery.refetch();
              if (isAdmin) void providersQuery.refetch();
            }}
          >
            Làm mới
          </Button>
        </div>
      </div>

      {/* Ghi chú phân tách trách nhiệm (Read-only đối với phát hành hóa đơn) */}
      <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-body-sm text-blue-900">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-blue-700" aria-hidden />
        <span>
          {isAdmin
            ? 'Chế độ Giám sát Quản trị viên: Xem toàn hệ thống, theo dõi sự cố phát hành thất bại, thống kê theo chi nhánh và quản lý cấu hình Nhà cung cấp HĐĐT. Nghiệp vụ phát hành hóa đơn do Thu ngân chi nhánh thực hiện.'
            : `Chế độ Quản lý Chi nhánh #${managerBranchId ?? '—'}: Theo dõi tiến độ xử lý của thu ngân, tra cứu, tải hóa đơn thuộc chi nhánh và xem thống kê doanh số hóa đơn. Không truy cập chi nhánh khác và không trực tiếp phát hành hóa đơn.`}
        </span>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card padding="md" accent="warning">
          <p className="text-caption text-gray-500">Chờ thu ngân xử lý</p>
          <p className="mt-1 text-h2 font-bold text-gray-900">
            {(stats?.pendingCount ?? 0) + (stats?.needInfoCount ?? 0)}
          </p>
          <p className="text-caption text-gray-500">
            {stats?.pendingCount ?? 0} mới · {stats?.needInfoCount ?? 0} chờ bổ sung
          </p>
        </Card>
        <Card padding="md" accent="error">
          <p className="text-caption text-gray-500">Phát hành thất bại</p>
          <p className="mt-1 text-h2 font-bold text-error-strong">{stats?.failedCount ?? 0}</p>
          <p className="text-caption text-gray-500">Cần đối soát NCC</p>
        </Card>
        <Card padding="md" accent="success">
          <p className="text-caption text-gray-500">Số lượng HĐ đã phát hành</p>
          <p className="mt-1 text-h2 font-bold text-success-strong">
            {stats?.totalIssuedInvoices ?? 0}
          </p>
          <p className="text-caption text-gray-500">Trên {stats?.totalRequests ?? 0} yêu cầu</p>
        </Card>
        <Card padding="md" accent="info">
          <p className="text-caption text-gray-500">Tổng tiền trước thuế</p>
          <p className="mt-1 text-body font-bold text-gray-900">
            {formatVnd(stats?.totalSubtotalAmount ?? 0)}
          </p>
          <p className="text-caption text-gray-500">
            Thuế GTGT: {formatVnd(stats?.totalTaxAmount ?? 0)}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-caption text-gray-500">Tổng giá trị hóa đơn</p>
          <p className="mt-1 text-body font-bold text-primary-700">
            {formatVnd(stats?.totalInvoiceAmount ?? 0)}
          </p>
          <p className="text-caption text-gray-500">Đã phát hành hợp lệ</p>
        </Card>
      </div>

      {/* Bộ lọc khoảng thời gian dùng chung */}
      {activeTab !== 'providers' && (
        <Card padding="md">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="vat-oversight-from" className="mb-1.5 block text-body-sm font-medium text-gray-800">
                Từ ngày
              </label>
              <input
                id="vat-oversight-from"
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setReqPage(1);
                  setInvPage(1);
                }}
                className="h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-body-sm text-gray-900"
              />
            </div>
            <div>
              <label htmlFor="vat-oversight-to" className="mb-1.5 block text-body-sm font-medium text-gray-800">
                Đến ngày
              </label>
              <input
                id="vat-oversight-to"
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setReqPage(1);
                  setInvPage(1);
                }}
                className="h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-body-sm text-gray-900"
              />
            </div>
            {(activeTab === 'requests' || activeTab === 'failed') && (
              <>
                <Input
                  label="Mã giao dịch / Mã yêu cầu"
                  value={transactionCode}
                  onChange={(e) => {
                    setTransactionCode(e.target.value);
                    setReqPage(1);
                  }}
                  placeholder="VD: 14, TXN-..., IR-..."
                />
                <Input
                  label="Mã số thuế / Tên doanh nghiệp"
                  value={companyName}
                  onChange={(e) => {
                    setCompanyName(e.target.value);
                    setReqPage(1);
                  }}
                  placeholder="Nhập công ty..."
                />
              </>
            )}
            {activeTab === 'invoices' && (
              <div className="sm:col-span-2">
                <Input
                  label="Tìm hóa đơn đã phát hành (Số HĐ / MST / Đơn vị mua / Mã tra cứu)"
                  value={invoiceKeyword}
                  onChange={(e) => {
                    setInvoiceKeyword(e.target.value);
                    setInvPage(1);
                  }}
                  placeholder="VD: 0001001, 0312345678, SIM-..."
                />
              </div>
            )}
          </div>

          {activeTab === 'requests' && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Input
                label="Lọc chính xác Mã số thuế"
                value={taxCode}
                onChange={(e) => {
                  setTaxCode(e.target.value);
                  setReqPage(1);
                }}
                placeholder="VD: 0312345678"
              />
              <div>
                <label htmlFor="vat-oversight-status" className="mb-1.5 block text-body-sm font-medium text-gray-800">
                  Trạng thái yêu cầu
                </label>
                <select
                  id="vat-oversight-status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as '' | InvoiceRequestStatus);
                    setReqPage(1);
                  }}
                  className="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-body text-gray-900"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Thanh chuyển Tab */}
      <div role="tablist" aria-label="Chức năng quản lý hóa đơn VAT" className="flex flex-wrap gap-2 border-b border-gray-200 pb-2">
        <Button
          role="tab"
          aria-selected={activeTab === 'requests'}
          variant={activeTab === 'requests' ? 'primary' : 'outline'}
          size="sm"
          onClick={() => setActiveTab('requests')}
        >
          Yêu cầu xuất hóa đơn
        </Button>
        {isAdmin && (
          <Button
            role="tab"
            aria-selected={activeTab === 'failed'}
            variant={activeTab === 'failed' ? 'danger' : 'outline'}
            size="sm"
            leftIcon={<AlertTriangle className="size-4" aria-hidden />}
            onClick={() => setActiveTab('failed')}
          >
            Theo dõi phát hành thất bại ({stats?.failedCount ?? 0})
          </Button>
        )}
        <Button
          role="tab"
          aria-selected={activeTab === 'invoices'}
          variant={activeTab === 'invoices' ? 'primary' : 'outline'}
          size="sm"
          leftIcon={<CheckCircle2 className="size-4" aria-hidden />}
          onClick={() => setActiveTab('invoices')}
        >
          Hóa đơn đã phát hành
        </Button>
        <Button
          role="tab"
          aria-selected={activeTab === 'statistics'}
          variant={activeTab === 'statistics' ? 'primary' : 'outline'}
          size="sm"
          leftIcon={<BarChart3 className="size-4" aria-hidden />}
          onClick={() => setActiveTab('statistics')}
        >
          {isAdmin ? 'Thống kê chi nhánh & thời gian' : 'Thống kê hóa đơn'}
        </Button>
        {isAdmin && (
          <Button
            role="tab"
            aria-selected={activeTab === 'providers'}
            variant={activeTab === 'providers' ? 'primary' : 'outline'}
            size="sm"
            leftIcon={<Settings2 className="size-4" aria-hidden />}
            onClick={() => setActiveTab('providers')}
          >
            Cấu hình Nhà cung cấp HĐĐT
          </Button>
        )}
      </div>

      {/* TAB 1 & TAB 2: Danh sách yêu cầu / Theo dõi lỗi */}
      {(activeTab === 'requests' || activeTab === 'failed') && (
        <Card padding="none">
          {requestsQuery.isLoading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12 w-full rounded" />
              <Skeleton className="h-12 w-full rounded" />
            </div>
          ) : reqRows.length === 0 ? (
            <div className="p-8 text-center text-body-sm text-gray-500">
              {activeTab === 'failed'
                ? 'Không có trường hợp phát hành hóa đơn thất bại nào cần cảnh báo.'
                : 'Không có yêu cầu xuất hóa đơn VAT phù hợp với bộ lọc.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-body-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-caption font-semibold uppercase text-gray-600">
                  <tr>
                    <th className="px-4 py-3">Mã yêu cầu / GD</th>
                    {isAdmin && <th className="px-4 py-3">Chi nhánh</th>}
                    <th className="px-4 py-3">Doanh nghiệp & MST</th>
                    <th className="px-4 py-3 text-right">Tổng thanh toán</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Tiến độ Thu ngân</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3 text-right">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {reqRows.map((row) => {
                    const st = INVOICE_REQUEST_STATUS_META[row.status];
                    const em = INVOICE_EMAIL_STATUS_META[row.emailStatus];
                    return (
                      <tr key={row.id} className="hover:bg-gray-50/80">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-gray-900">{row.requestCode}</p>
                          <p className="font-mono text-caption text-gray-500">
                            GD #{row.paymentId} · {formatInvoiceDateTime(row.requestedAt)}
                          </p>
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-caption font-medium text-gray-700">
                            {row.branchName || `Chi nhánh #${row.branchId}`}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <p className="font-medium text-gray-900">{row.companyName}</p>
                          <p className="font-mono text-caption text-gray-600">MST: {row.taxCode}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-gray-900 tabular-nums">
                          {formatVnd(row.totalAmount)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {row.failureReason && (
                            <p className="mt-1 max-w-xs text-caption text-error-strong">
                              {row.failureReason}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-caption text-gray-700">
                          <p>Tiếp nhận: <span className="font-medium">{row.acceptedBy ?? 'Chưa nhận'}</span></p>
                          <p>Xử lý: <span className="font-medium">{row.processedBy ?? '—'}</span></p>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={em.tone}>{em.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            leftIcon={<Eye className="size-3.5" aria-hidden />}
                            onClick={() => setSelectedRequestId(row.id)}
                          >
                            Xem chi tiết
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {reqTotalPages > 1 && (
            <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-body-sm">
              <span className="text-gray-600">
                Trang {reqPage} / {reqTotalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={reqPage <= 1}
                  onClick={() => setReqPage((p) => p - 1)}
                >
                  Trước
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={reqPage >= reqTotalPages}
                  onClick={() => setReqPage((p) => p + 1)}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: Hóa đơn đã phát hành */}
      {activeTab === 'invoices' && (
        <Card padding="none">
          {invoicesQuery.isLoading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12 w-full rounded" />
              <Skeleton className="h-12 w-full rounded" />
            </div>
          ) : invRows.length === 0 ? (
            <div className="p-8 text-center text-body-sm text-gray-500">
              Chưa có hóa đơn điện tử nào được phát hành trong phạm vi lọc.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-body-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-caption font-semibold uppercase text-gray-600">
                  <tr>
                    <th className="px-4 py-3">Số hóa đơn / Ký hiệu</th>
                    <th className="px-4 py-3">Đơn vị mua & MST</th>
                    <th className="px-4 py-3 text-right">Trước thuế</th>
                    <th className="px-4 py-3 text-right">Thuế GTGT</th>
                    <th className="px-4 py-3 text-right">Tổng tiền</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Thời điểm phát hành</th>
                    <th className="px-4 py-3 text-right">Tải hóa đơn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {invRows.map((inv) => (
                    <tr key={inv.id} className="hover:bg-gray-50/80">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-gray-900">
                          {inv.invoiceNumber ?? `#${inv.id}`}
                        </p>
                        <p className="font-mono text-caption text-gray-500">
                          {inv.symbol ?? '1C26TAA'} · Mã tra cứu: {inv.lookupCode ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-900">{inv.buyerName}</p>
                        <p className="font-mono text-caption text-gray-600">
                          MST: {inv.buyerTaxCode ?? 'Khách lẻ'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatVnd(inv.subtotalAmount)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatVnd(inv.vatAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900 tabular-nums">
                        {formatVnd(inv.totalAmount)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={inv.status === 'Issued' ? 'success' : 'neutral'}>
                          {inv.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-caption text-gray-600">
                        {formatInvoiceDateTime(inv.issuedAt ?? inv.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            loading={downloadingKey === `${inv.id}-pdf`}
                            leftIcon={<Download className="size-3.5" aria-hidden />}
                            onClick={() =>
                              void handleDownloadIssued(inv.id, inv.invoiceNumber, inv.lookupCode, 'pdf')
                            }
                          >
                            PDF
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            loading={downloadingKey === `${inv.id}-xml`}
                            leftIcon={<FileCode2 className="size-3.5" aria-hidden />}
                            onClick={() =>
                              void handleDownloadIssued(inv.id, inv.invoiceNumber, inv.lookupCode, 'xml')
                            }
                          >
                            XML
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {invTotalPages > 1 && (
            <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-body-sm">
              <span className="text-gray-600">
                Trang {invPage} / {invTotalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={invPage <= 1}
                  onClick={() => setInvPage((p) => p - 1)}
                >
                  Trước
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={invPage >= invTotalPages}
                  onClick={() => setInvPage((p) => p + 1)}
                >
                  Sau
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* TAB 4: Thống kê */}
      {activeTab === 'statistics' && (
        <div className="space-y-4">
          {isAdmin && (
            <Card padding="md" className="space-y-3">
              <h2 className="text-body font-bold text-gray-900">
                Thống kê hóa đơn VAT theo Chi nhánh
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-body-sm">
                  <thead className="border-b border-gray-200 bg-gray-50 text-caption font-semibold uppercase text-gray-600">
                    <tr>
                      <th className="px-4 py-2.5">Chi nhánh</th>
                      <th className="px-4 py-2.5 text-right">Đang chờ</th>
                      <th className="px-4 py-2.5 text-right">Lỗi phát hành</th>
                      <th className="px-4 py-2.5 text-right">Đã phát hành</th>
                      <th className="px-4 py-2.5 text-right">Trước thuế</th>
                      <th className="px-4 py-2.5 text-right">Thuế GTGT</th>
                      <th className="px-4 py-2.5 text-right">Tổng giá trị HĐ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(stats?.branchStats ?? []).map((b) => (
                      <tr key={b.branchId}>
                        <td className="px-4 py-2.5 font-medium text-gray-900">
                          {b.branchName} (#{b.branchId})
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{b.pendingCount}</td>
                        <td className="px-4 py-2.5 text-right text-error-strong tabular-nums">
                          {b.failedCount}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-success-strong tabular-nums">
                          {b.issuedCount}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatVnd(b.subtotalAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatVnd(b.taxAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-gray-900 tabular-nums">
                          {formatVnd(b.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card padding="md" className="space-y-3">
            <h2 className="text-body font-bold text-gray-900">
              Thống kê số lượng & giá trị hóa đơn theo ngày
            </h2>
            {(stats?.dailyStats ?? []).length === 0 ? (
              <p className="text-body-sm text-gray-500">
                Chưa có dữ liệu phát sinh trong khoảng thời gian đã chọn.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-body-sm">
                  <thead className="border-b border-gray-200 bg-gray-50 text-caption font-semibold uppercase text-gray-600">
                    <tr>
                      <th className="px-4 py-2.5">Ngày</th>
                      <th className="px-4 py-2.5 text-right">Tổng yêu cầu</th>
                      <th className="px-4 py-2.5 text-right">Số HĐ phát hành</th>
                      <th className="px-4 py-2.5 text-right">Tiền trước thuế</th>
                      <th className="px-4 py-2.5 text-right">Tiền thuế GTGT</th>
                      <th className="px-4 py-2.5 text-right">Tổng giá trị HĐ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {(stats?.dailyStats ?? []).map((d) => (
                      <tr key={d.date}>
                        <td className="px-4 py-2.5 font-mono font-medium text-gray-900">{d.date}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{d.requestCount}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-success-strong tabular-nums">
                          {d.issuedCount}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatVnd(d.subtotalAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatVnd(d.taxAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-gray-900 tabular-nums">
                          {formatVnd(d.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 5: Cấu hình Nhà cung cấp dịch vụ HĐĐT (Chỉ Admin) */}
      {isAdmin && activeTab === 'providers' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-body-sm text-amber-950">
            <strong>Quy tắc bảo mật tích hợp HĐĐT:</strong> Toàn bộ thông tin xác thực API (App ID,
            Secret Token, Username/Password ký số của MISA meInvoice, Viettel S-Invoice, VNPT Invoice)
            bắt buộc cấu hình qua <code>Environment Variables</code> của máy chủ{' '}
            <code>payment-service</code> — tuyệt đối không lưu hoặc hiển thị khóa bí mật trên cơ sở dữ
            liệu / trình duyệt.
          </div>

          {providersQuery.isLoading ? (
            <Skeleton className="h-44 w-full rounded" />
          ) : (
            (providersQuery.data ?? []).map((p) => (
              <ProviderConfigEditorCard key={p.providerCode} provider={p} />
            ))
          )}
        </div>
      )}

      {/* Modal chi tiết ở chế độ Read-only + Download ('viewer') */}
      <InvoiceRequestDetailModal
        requestId={selectedRequestId}
        open={selectedRequestId !== null}
        onClose={() => setSelectedRequestId(null)}
        mode="viewer"
        allowDownload
      />
    </div>
  );
}

export function ManagerVatInvoicesPage() {
  return <SharedVatInvoicesOversightPage role="manager" />;
}

export function AdminVatInvoicesPage() {
  return <SharedVatInvoicesOversightPage role="admin" />;
}

export default ManagerVatInvoicesPage;
