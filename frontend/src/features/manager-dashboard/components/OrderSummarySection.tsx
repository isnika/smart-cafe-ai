import { useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { subMonths } from 'date-fns';
import { CalendarDays, ReceiptText } from 'lucide-react';
import { orderApi } from '@/shared/api';
import type { OrderSummary } from '@/shared/api/order';
import type { FulfillmentType, OrderSource, OrderStatus } from '@/shared/types';
import { DAY_ORDERS_REFETCH_MS } from '@/features/staff-dashboard/hooks/useDayOrders';
import { Card, Skeleton } from '@/shared/ui';
import { SectionEmpty, SectionError } from './SectionState';

interface DateRange {
  from: string;
  to: string;
}

type SummaryRow = { key: string; label: string; count: number };

const STATUS_LABEL: Record<OrderStatus, string> = {
  Pending_Payment: 'Chờ thanh toán',
  Pending: 'Chờ xác nhận',
  Confirmed: 'Đã xác nhận',
  Preparing: 'Đang pha chế',
  Ready: 'Sẵn sàng',
  Shipping: 'Đang giao',
  Served: 'Đã phục vụ',
  Completed: 'Hoàn thành',
  Cancelled: 'Đã huỷ',
  Rejected: 'Bị từ chối',
};
const FULFILLMENT_LABEL: Record<FulfillmentType, string> = { Dine_In: 'Tại bàn', Pickup: 'Mang đi', Delivery: 'Giao hàng' };
const SOURCE_LABEL: Record<OrderSource, string> = { QR: 'QR', POS: 'POS', Online: 'Online' };
const FIELD_CLASS = 'h-10 rounded-md border border-gray-300 bg-white px-3 text-body text-gray-800';

function formatDateInput(now: Date) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function formatDateDisplay(value: string) {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  return `${day}-${month}-${year}`;
}

function formatDateDraft(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
}

function parseDateDisplay(value: string) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);
  if (!match) return null;
  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${yearText}-${monthText}-${dayText}`;
}

function initialDateRange(): DateRange {
  const today = new Date();
  return { from: formatDateInput(subMonths(today, 1)), to: formatDateInput(today) };
}

function Breakdown({ title, rows, total }: { title: string; rows: SummaryRow[]; total: number }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 text-body font-medium text-gray-700">{title}</h3>
      {rows.length ? (
        <ul className="space-y-2">
          {rows.map(({ key, label, count }) => {
            const percent = total > 0 ? (count / total) * 100 : 0;
            return (
              <li key={key}>
                <div className="flex justify-between gap-3 text-caption">
                  <span className="text-gray-700">{label}</span>
                  <span className="shrink-0 text-gray-600">{count} đơn · {Math.round(percent)}%</span>
                </div>
                <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded bg-gray-100">
                  <div className="h-full rounded bg-primary-500" style={{ width: `${percent}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-caption text-gray-500">Chưa có dữ liệu.</p>
      )}
    </section>
  );
}

function rowsForSummary(summary: OrderSummary) {
  return {
    status: summary.byStatus.map(({ status, count }) => ({ key: status, label: STATUS_LABEL[status], count })),
    fulfillment: summary.byFulfillment.map(({ fulfillmentType, count }) => ({
      key: fulfillmentType,
      label: FULFILLMENT_LABEL[fulfillmentType],
      count,
    })),
    source: summary.bySource.map(({ orderSource, count }) => ({ key: orderSource, label: SOURCE_LABEL[orderSource], count })),
  };
}

export function OrderSummarySection({ branchId }: { branchId: number | null }) {
  const [range, setRange] = useState(initialDateRange);
  const [fromInput, setFromInput] = useState(() => formatDateDisplay(range.from));
  const [toInput, setToInput] = useState(() => formatDateDisplay(range.to));
  const fromPicker = useRef<HTMLInputElement>(null);
  const toPicker = useRef<HTMLInputElement>(null);
  const today = formatDateInput(new Date());
  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(range.to) && range.to <= today && (!range.from || (/^\d{4}-\d{2}-\d{2}$/.test(range.from) && range.from <= range.to));
  const queryRange = { from: range.from || undefined, to: range.to };
  const summaryQuery = useQuery({
    queryKey: ['manager', 'order-summary', branchId, queryRange.from, queryRange.to],
    queryFn: ({ signal }) => orderApi.getOrderSummary(branchId!, queryRange.from, queryRange.to, signal),
    enabled: branchId !== null && validRange,
    refetchInterval: DAY_ORDERS_REFETCH_MS,
  });
  const updateFrom = (from: string) => {
    if (from && (!/^\d{4}-\d{2}-\d{2}$/.test(from) || from > today)) return;
    const to = from && from > range.to ? from : range.to;
    setRange({ from, to });
    setFromInput(formatDateDisplay(from));
    setToInput(formatDateDisplay(to));
  };
  const updateTo = (to: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to > today || (range.from && to < range.from)) return;
    setRange((current) => ({ ...current, to }));
    setToInput(formatDateDisplay(to));
  };
  const updateFromInput = (value: string) => {
    const formatted = formatDateDraft(value);
    if (!formatted) updateFrom('');
    else {
      const parsed = parseDateDisplay(formatted);
      if (parsed && parsed <= today) updateFrom(parsed);
      else setFromInput(formatted);
    }
  };
  const updateToInput = (value: string) => {
    const formatted = formatDateDraft(value);
    const parsed = parseDateDisplay(formatted);
    if (parsed && parsed <= today && (!range.from || parsed >= range.from)) updateTo(parsed);
    else setToInput(formatted);
  };
  const openPicker = (picker: HTMLInputElement | null) => {
    picker?.showPicker();
  };
  const parsedFromInput = parseDateDisplay(fromInput);
  const parsedToInput = parseDateDisplay(toInput);
  const fromInputInvalid = !!fromInput && (!parsedFromInput || parsedFromInput > today || parsedFromInput !== range.from);
  const toInputInvalid = !parsedToInput || parsedToInput > today || (range.from && parsedToInput < range.from) || parsedToInput !== range.to;

  let content: ReactNode;
  if (branchId === null) {
    content = <SectionEmpty>Tài khoản chưa được gán chi nhánh</SectionEmpty>;
  } else if (!validRange) {
    content = <SectionEmpty>Vui lòng chọn khoảng ngày hợp lệ để xem thống kê.</SectionEmpty>;
  } else if (summaryQuery.isPending) {
    content = <Skeleton className="h-52" />;
  } else if (summaryQuery.isError) {
    content = <SectionError title="Không tải được thống kê đơn hàng" message={summaryQuery.error instanceof Error ? summaryQuery.error.message : undefined} onRetry={() => void summaryQuery.refetch()} retrying={summaryQuery.isFetching} />;
  } else if (summaryQuery.data.totalOrders === 0) {
    content = <SectionEmpty>Không có đơn hàng trong khoảng thời gian đã chọn.</SectionEmpty>;
  } else {
    const rows = rowsForSummary(summaryQuery.data);
    content = (
      <>
        <div className="mb-4 rounded-lg bg-primary-50 p-4">
          <p className="text-caption text-gray-600">Tổng số đơn</p>
          <p className="mt-1 flex items-center gap-2 text-h2 font-semibold text-primary-800">
            <ReceiptText aria-hidden className="size-5" /> {summaryQuery.data.totalOrders.toLocaleString('vi-VN')}
          </p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          <Breakdown title="Theo trạng thái" rows={rows.status} total={summaryQuery.data.totalOrders} />
          <Breakdown title="Theo hình thức" rows={rows.fulfillment} total={summaryQuery.data.totalOrders} />
          <Breakdown title="Theo nguồn" rows={rows.source} total={summaryQuery.data.totalOrders} />
        </div>
      </>
    );
  }

  return (
    <Card padding="md">
      <div className="mb-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-h4 text-gray-900">
            <CalendarDays aria-hidden className="size-5 text-primary-600" /> Thống kê đơn hàng
          </h2>
          <p className="mt-1 text-caption text-gray-500">Tổng đơn và cơ cấu theo thời gian tạo đơn.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:w-[26rem]">
          <label className="min-w-0 text-caption font-medium text-gray-700">
            Từ ngày
            <span className="mt-1 flex gap-1">
              <input
                aria-label="Ngày bắt đầu thống kê"
                aria-invalid={fromInputInvalid}
                className={`block w-full min-w-0 ${FIELD_CLASS}${fromInputInvalid ? ' border-error' : ''}`}
                inputMode="numeric"
                maxLength={10}
                placeholder="dd-mm-yyyy"
                type="text"
                value={fromInput}
                onChange={(event) => updateFromInput(event.target.value)}
              />
              <button type="button" aria-label="Mở lịch ngày bắt đầu" className="grid size-10 shrink-0 place-items-center rounded-md border border-gray-300 bg-white text-gray-600 hover:bg-gray-50" onClick={() => openPicker(fromPicker.current)}>
                <CalendarDays aria-hidden className="size-4" />
              </button>
              <input ref={fromPicker} aria-label="Lịch ngày bắt đầu" className="sr-only" lang="vi-VN" type="date" max={today} value={range.from} onChange={(event) => updateFrom(event.target.value)} />
            </span>
          </label>
          <label className="min-w-0 text-caption font-medium text-gray-700">
            Đến ngày
            <span className="mt-1 flex gap-1">
              <input
                aria-label="Ngày kết thúc thống kê"
                aria-invalid={toInputInvalid}
                className={`block w-full min-w-0 ${FIELD_CLASS}${toInputInvalid ? ' border-error' : ''}`}
                inputMode="numeric"
                maxLength={10}
                placeholder="dd-mm-yyyy"
                type="text"
                value={toInput}
                onChange={(event) => updateToInput(event.target.value)}
              />
              <button type="button" aria-label="Mở lịch ngày kết thúc" className="grid size-10 shrink-0 place-items-center rounded-md border border-gray-300 bg-white text-gray-600 hover:bg-gray-50" onClick={() => openPicker(toPicker.current)}>
                <CalendarDays aria-hidden className="size-4" />
              </button>
              <input ref={toPicker} aria-label="Lịch ngày kết thúc" className="sr-only" lang="vi-VN" type="date" min={range.from || undefined} max={today} value={range.to} onChange={(event) => updateTo(event.target.value)} />
            </span>
          </label>
        </div>
      </div>
      {content}
    </Card>
  );
}
