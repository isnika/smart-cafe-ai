import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search } from 'lucide-react';
import { cashierShiftApi, isApiError, paymentApi } from '@/shared/api';
import { useAuthBranchId } from '@/features/auth/branch-context';
import { cn } from '@/shared/lib/cn';
import { formatVnd } from '@/shared/lib';
import type { OrderDetail } from '@/shared/types';
import { Button, Skeleton } from '@/shared/ui';
import { cashierShiftQuery, useCashierFeed, useCurrentCashierShift } from '../hooks/useCashier';
import { cashierGroup, GROUP_LABEL, matchesSearch, type CashierGroup } from '../model';
import { BillModal } from './BillModal';
import { CashierOrderCard } from './CashierOrderCard';

type Filter = 'all' | CashierGroup;
const GROUPS: CashierGroup[] = ['awaiting_counter', 'paid_online'];
const EMPTY: Record<CashierGroup, string> = {
  awaiting_counter: 'Không có đơn nào đang chờ thu tại quầy.',
  paid_online: 'Chưa có đơn trả online nào đang mở.',
};

const pill = (active: boolean) =>
  cn('rounded-md px-3 py-1.5 text-body font-medium transition-colors', active ? 'bg-primary-600 text-white' : 'border border-gray-200 bg-white text-gray-800 hover:bg-gray-50');

const parseCashInput = (value: string): number | null => {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  return Number.isSafeInteger(amount) ? amount : null;
};

function CashierShiftPanel() {
  const branchId = useAuthBranchId();
  const queryClient = useQueryClient();
  const shift = useCurrentCashierShift();
  const [openingCash, setOpeningCash] = useState('0');
  const [closingCash, setClosingCash] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const openShift = useMutation({
    mutationFn: cashierShiftApi.openCashierShift,
    onSuccess: async () => {
      setInputError(null);
      await queryClient.invalidateQueries({ queryKey: cashierShiftQuery().queryKey });
    },
  });
  const closeShift = useMutation({
    mutationFn: ({ id, cash }: { id: number; cash: number }) => cashierShiftApi.closeCashierShift(id, { closingCash: cash }),
    onSuccess: async () => {
      setInputError(null);
      await queryClient.invalidateQueries({ queryKey: cashierShiftQuery().queryKey });
    },
  });
  const noOpenShift = shift.error instanceof cashierShiftApi.NoOpenCashierShiftError;

  const submitOpen = () => {
    const cash = parseCashInput(openingCash);
    if (branchId === null) {
      setInputError('Tài khoản chưa được gán chi nhánh.');
      return;
    }
    if (cash === null) {
      setInputError('Nhập số tiền đầu ca là số nguyên không âm.');
      return;
    }
    setInputError(null);
    openShift.mutate({ branchId, openingCash: cash });
  };

  const submitClose = () => {
    const cash = parseCashInput(closingCash);
    if (!shift.data || cash === null) {
      setInputError('Nhập số tiền kiểm đếm cuối ca là số nguyên không âm.');
      return;
    }
    setInputError(null);
    closeShift.mutate({ id: shift.data.id, cash });
  };

  return (
    <section aria-label="Quản lý ca thu ngân" className="space-y-3 rounded-lg border border-primary-100 bg-primary-50 p-4">
      <h3 className="text-body font-semibold text-gray-900">Ca thu ngân</h3>
      {shift.isPending ? (
        <p role="status" className="text-body text-gray-600">Đang kiểm tra ca hiện tại…</p>
      ) : shift.isError && !noOpenShift ? (
        <div role="alert" className="space-y-2 text-body text-error-strong">
          <p>Không tải được trạng thái ca: {shift.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void shift.refetch()}>Thử lại</Button>
        </div>
      ) : shift.data && !shift.isError ? (
        <div className="space-y-3">
          <p role="status" className="text-body text-gray-700">
            Ca #{shift.data.id} đang mở · Tiền đầu ca {formatVnd(shift.data.openingCash)}
          </p>
          {shift.data.expectedCash !== null && (
            <p className="text-body text-gray-700">Tiền mặt dự kiến: {formatVnd(shift.data.expectedCash)}</p>
          )}
          <label className="block space-y-1 text-body text-gray-700">
            <span>Tiền mặt kiểm đếm cuối ca</span>
            <input
              aria-label="Tiền mặt kiểm đếm cuối ca"
              inputMode="numeric"
              pattern="[0-9]*"
              value={closingCash}
              onChange={(event) => { setClosingCash(event.target.value); setInputError(null); }}
              className="h-10 w-full rounded-md border border-primary-100 bg-white px-3"
            />
          </label>
          {inputError && <p role="alert" className="text-body text-error-strong">{inputError}</p>}
          {closeShift.error && <p role="alert" className="text-body text-error-strong">{closeShift.error.message}</p>}
          <Button onClick={submitClose} loading={closeShift.isPending} disabled={closeShift.isPending}>
            Đóng ca
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-body text-gray-700">Chưa có ca thu ngân đang mở. Mở ca trước khi thu tiền tại quầy.</p>
          {branchId === null && <p role="alert" className="text-body text-error-strong">Tài khoản chưa được gán chi nhánh. Liên hệ quản lý để mở ca.</p>}
          <label className="block space-y-1 text-body text-gray-700">
            <span>Tiền mặt đầu ca</span>
            <input
              aria-label="Tiền mặt đầu ca"
              inputMode="numeric"
              pattern="[0-9]*"
              value={openingCash}
              onChange={(event) => { setOpeningCash(event.target.value); setInputError(null); }}
              className="h-10 w-full rounded-md border border-primary-100 bg-white px-3"
            />
          </label>
          {inputError && <p role="alert" className="text-body text-error-strong">{inputError}</p>}
          {openShift.error && <p role="alert" className="text-body text-error-strong">{openShift.error.message}</p>}
          <Button onClick={submitOpen} loading={openShift.isPending} disabled={openShift.isPending || branchId === null}>
            Mở ca thu ngân
          </Button>
        </div>
      )}
    </section>
  );
}

export function CashierTab() {
  const feed = useCashierFeed();
  const branchId = useAuthBranchId();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<number | null>(null);
  const payments = useQuery({
    queryKey: ['cashier', 'successful-payments', branchId, feed.dataUpdatedAt],
    gcTime: 0,
    queryFn: () => paymentApi.listPayments({ branchId: branchId ?? undefined, status: 'Success', size: 100 }),
    enabled: !!feed.data,
    retry: false,
  });
  const paymentsLoading = payments.isFetching;

  // Mốc thời gian = lúc dữ liệu được tải (cập nhật theo polling) → render thuần.
  const now = feed.dataUpdatedAt;
  const rows = useMemo(() => {
    const items = feed.data?.items ?? [];
    const paymentResults = payments.data ?? [];
    const byGroup: Record<CashierGroup, OrderDetail[]> = { awaiting_counter: [], paid_online: [] };
    const totals: Record<CashierGroup, number> = { awaiting_counter: 0, paid_online: 0 };
    for (const o of items) {
      const payResult = paymentResults.find((item) => item.payment.status === 'Success' && item.allocations.some((allocation) => allocation.orderId === o.id));
      const success = payResult?.payment;
      const g = cashierGroup(o, success ? { paymentMethod: success.paymentMethod, status: success.status } : null);
      if (!g) continue;
      totals[g] += 1;
      if (matchesSearch(o, q)) byGroup[g].push(o);
    }
    return { byGroup, totals };
  }, [feed.data, payments.data, q]);

  const selected = openId === null ? null : (feed.data?.items.find((o) => o.id === openId) ?? null);
  const searching = q.trim() !== '';
  const hasData = feed.data !== undefined;
  const visible = GROUPS.filter((g) => filter === 'all' || filter === g);
  const shownCount = visible.reduce((n, g) => n + rows.byGroup[g].length, 0);

  return (
    <section aria-label="Thu ngân" className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-h3 text-gray-900">Thu ngân</h2>
        <Button variant="outline" size="sm" loading={feed.isFetching && hasData} leftIcon={<RefreshCw className="size-4" aria-hidden />} onClick={() => void feed.refetch()}>
          Tải lại
        </Button>
      </div>

      <CashierShiftPanel />

      <label className="relative block">
        <span className="sr-only">Tìm theo mã đơn / số bàn</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm theo mã đơn / số bàn"
          className="h-11 w-full rounded-md border border-primary-100 bg-primary-50 pl-9 pr-3 text-body"
        />
      </label>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc theo trạng thái thanh toán">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')} className={pill(filter === 'all')}>
          Tất cả ({rows.totals.awaiting_counter + rows.totals.paid_online})
        </button>
        {GROUPS.map((g) => (
          <button key={g} type="button" aria-pressed={filter === g} onClick={() => setFilter(g)} className={pill(filter === g)}>
            {g === 'awaiting_counter' ? '🔵' : '🟢'} {GROUP_LABEL[g]} ({rows.totals[g]})
          </button>
        ))}
      </div>

      {feed.isPending && (
        <div className="space-y-3" aria-busy aria-label="Đang tải danh sách thu ngân">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      )}

      {feed.isError && (
        <div role="alert" className="rounded-lg border border-error/30 bg-error-soft p-4 text-error-strong">
          <p className="font-medium">{hasData ? 'Không cập nhật được danh sách' : 'Không tải được danh sách thu ngân'}</p>
          <p className="text-body">{isApiError(feed.error) ? feed.error.message : 'Vui lòng thử lại.'}{hasData ? ' Đang hiển thị dữ liệu lần tải trước.' : ''}</p>
          <Button className="mt-3" variant="outline" size="sm" onClick={() => void feed.refetch()}>
            Thử lại
          </Button>
        </div>
      )}

      {hasData && shownCount === 0 && searching && (
        <p role="status" className="rounded-lg border border-dashed border-gray-300 py-8 text-center text-gray-500">Không có đơn nào khớp “{q.trim()}”.</p>
      )}

      {hasData &&
        visible.map((g) => (
          g === 'paid_online' && paymentsLoading ? null :
          <section key={g} aria-label={GROUP_LABEL[g]} className="space-y-2">
            {rows.byGroup[g].length === 0 ? (
              !searching && <p role="status" className="rounded-lg border border-dashed border-gray-300 py-6 text-center text-body text-gray-500">{EMPTY[g]}</p>
            ) : (
              <ul className="space-y-2">
                {rows.byGroup[g].map((o) => (
                  <li key={o.id}>
                    <CashierOrderCard order={o} group={g} now={now} onOpen={setOpenId} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}

      <BillModal open={openId !== null} order={selected} onClose={() => setOpenId(null)} />
    </section>
  );
}
