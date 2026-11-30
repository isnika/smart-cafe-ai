import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Boxes, LayoutDashboard, ReceiptText, TrendingUp } from 'lucide-react';
import { PATHS } from '@/app/routes';
import { useAuthBranchId } from '@/features/auth/branch-context';
import { countByStatus } from '@/features/manager-inventory/model';
import { useInventoryStock } from '@/features/manager-inventory/hooks/useInventory';
import { StatCard } from '@/features/staff-dashboard/components/StatCard';
import { isApiError, orderApi } from '@/shared/api';
import { formatVnd } from '@/shared/lib';
import { Card, Skeleton } from '@/shared/ui';
import { DateField } from '../components/DateField';
import { LowStockCard } from '../components/LowStockCard';
import { OrderMixCard } from '../components/OrderMixCard';
import { OrderStatusCard } from '../components/OrderStatusCard';
import { SectionEmpty, SectionError } from '../components/SectionState';
import { formatPercent } from '../model';

const NO_VALUE = '—';

const localDateString = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function ManagerDashboardPage() {
  const branchId = useAuthBranchId();
  const currentDate = new Date();
  const today = localDateString(currentDate);
  const [from, setFrom] = useState(() => localDateString(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1)));
  const [to, setTo] = useState(today);
  const summaryQuery = useQuery({
    queryKey: ['manager', 'order-summary', branchId, from, to],
    queryFn: ({ signal }) => {
      if (branchId === null) throw new Error('Không xác định được chi nhánh của tài khoản quản lý.');
      return orderApi.getOrderSummary(branchId, from, to, signal);
    },
    enabled: branchId !== null && from <= to && to <= today,
  });
  const stock = useInventoryStock(branchId);
  const stockCounts = useMemo(() => (stock.data ? countByStatus(stock.data) : null), [stock.data]);
  const summary = summaryQuery.data;

  const cancelledOrders = summary?.byStatus
    .filter((row) => row.status === 'Cancelled' || row.status === 'Rejected')
    .reduce((total, row) => total + row.count, 0) ?? 0;
  const cancelRate = summary && summary.totalOrders > 0 ? cancelledOrders / summary.totalOrders : 0;
  const averageOrderValue = summary && summary.completedOrders > 0 ? summary.totalRevenue / summary.completedOrders : 0;
  const orderMix = summary
    ? {
        total: summary.totalOrders,
        byFulfillment: {
          Dine_In: summary.byFulfillment.find((row) => row.fulfillmentType === 'Dine_In')?.count ?? 0,
          Pickup: summary.byFulfillment.find((row) => row.fulfillmentType === 'Pickup')?.count ?? 0,
          Delivery: summary.byFulfillment.find((row) => row.fulfillmentType === 'Delivery')?.count ?? 0,
        },
        bySource: {
          QR: summary.bySource.find((row) => row.orderSource === 'QR')?.count ?? 0,
          POS: summary.bySource.find((row) => row.orderSource === 'POS')?.count ?? 0,
          Online: summary.bySource.find((row) => row.orderSource === 'Online')?.count ?? 0,
        },
      }
    : null;

  const needRestock = stockCounts ? stockCounts.low + stockCounts.out : null;
  const stockKpi = (() => {
    if (branchId === null) return { value: NO_VALUE, hint: 'Tài khoản chưa được gán chi nhánh' };
    if (needRestock !== null && stockCounts) return { value: String(needRestock), hint: `${stockCounts.out} hết hàng` };
    return { value: NO_VALUE, hint: stock.isError ? 'Không tải được dữ liệu kho' : undefined };
  })();

  return (
    <div className="space-y-4">
      <div>
        <p className="text-caption text-gray-500">Quản lý / Tổng quan</p>
        <h1 className="flex items-center gap-2 text-h2 text-gray-900">
          <LayoutDashboard aria-hidden className="size-6 text-primary-600" /> Tổng quan chi nhánh
        </h1>
      </div>
      <Link to={PATHS.managerReviews} className="inline-block rounded border border-primary-300 bg-white px-4 py-2 text-primary-700">Quản lý đánh giá</Link>

      <Card padding="md" aria-busy={summaryQuery.isPending}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-h4 text-gray-900">Tổng quan đơn hàng</h2>
            <p className="mt-1 text-caption text-gray-500">Các chỉ số và cơ cấu đơn được tính đồng nhất trong khoảng thời gian đã chọn.</p>
          </div>
          <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-2">
            <DateField
              label="Từ ngày"
              value={from}
              max={to < today ? to : today}
              onChange={(nextFrom) => {
                setFrom(nextFrom);
                if (nextFrom > to) setTo(nextFrom);
              }}
            />
            <DateField
              label="Đến ngày"
              value={to}
              min={from}
              max={today}
              onChange={setTo}
            />
          </div>
        </div>
        {branchId === null ? (
          <SectionEmpty>Tài khoản chưa được gán chi nhánh</SectionEmpty>
        ) : summaryQuery.isPending ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28" />)}</div>
            <Skeleton className="h-64" />
          </div>
        ) : summaryQuery.isError ? (
          <SectionError
            title="Không tải được thống kê đơn hàng"
            message={isApiError(summaryQuery.error) ? summaryQuery.error.message : undefined}
            onRetry={() => void summaryQuery.refetch()}
            retrying={summaryQuery.isFetching}
          />
        ) : summary && orderMix ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <StatCard label="Tổng đơn" value={String(summary.totalOrders)} icon={ReceiptText} hint="Bao gồm đơn huỷ và từ chối" />
              <StatCard label="Đơn hoàn thành" value={String(summary.completedOrders)} icon={LayoutDashboard} />
              <StatCard label="Doanh thu hoàn thành" value={formatVnd(summary.totalRevenue)} icon={TrendingUp} hint="Tổng giá trị đơn hoàn thành" />
              <StatCard label="Giá trị TB/đơn" value={formatVnd(averageOrderValue)} icon={LayoutDashboard} hint="Tính trên đơn hoàn thành" />
              <StatCard label="Tỉ lệ huỷ/từ chối" value={formatPercent(cancelRate)} icon={AlertTriangle} hint={`${cancelledOrders} trên ${summary.totalOrders} đơn`} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <OrderStatusCard statuses={summary.byStatus} total={summary.totalOrders} />
              <Card padding="md">
                <h3 className="mb-3 text-body font-medium text-gray-700">Cơ cấu theo hình thức và nguồn</h3>
                <OrderMixCard mix={orderMix} note="Tính tất cả đơn trong khoảng thời gian đã chọn." />
              </Card>
            </div>
          </div>
        ) : (
          <SectionEmpty>Không có dữ liệu thống kê cho khoảng thời gian này</SectionEmpty>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_2fr]">
        <div>
          {branchId !== null && stock.isPending ? (
            <Skeleton className="h-28" />
          ) : (
            <StatCard label="Nguyên liệu cần nhập" value={stockKpi.value} icon={Boxes} hint={stockKpi.hint} />
          )}
        </div>
        <Card padding="md">
          <h2 className="mb-3 flex items-center gap-2 text-h4 text-gray-900">
            <Boxes aria-hidden className="size-5 text-primary-600" /> Cảnh báo kho
          </h2>
          <LowStockCard branchId={branchId} stock={stock} />
        </Card>
      </div>
    </div>
  );
}
