import { CalendarDays, Sparkles } from 'lucide-react';
import { formatVnd } from '@/shared/lib';
import { Card } from '@/shared/ui';
import type { RevenuePoint } from '../model';

const fullDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function NextDayRevenueCard({ point, modelVersion }: { point: RevenuePoint; modelVersion?: string }) {
  const dateLabel = fullDate(point.date);

  return (
    <Card
      padding="lg"
      aria-label={`Dự báo doanh thu ngày mai ${formatVnd(point.predicted)} cho ngày ${dateLabel}`}
      className="relative overflow-hidden border-primary-200 bg-gradient-to-br from-primary-50 via-white to-white"
    >
      <div aria-hidden className="absolute -right-12 -top-12 size-36 rounded-full bg-primary-100/70" />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-100 text-primary-700">
              <CalendarDays aria-hidden className="size-6" />
            </span>
            <div>
              <p className="text-caption font-semibold uppercase tracking-wide text-primary-700">Dự báo doanh thu</p>
              <h2 className="text-h3 text-gray-950">Ngày mai</h2>
              <p className="text-body font-medium text-gray-700">Ngày kế tiếp · {dateLabel}</p>
            </div>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-body text-gray-600">
            <Sparkles aria-hidden className="size-4 text-primary-600" /> Dựa trên lịch sử doanh thu của chi nhánh
          </p>
        </div>

        <div className="rounded-xl border border-primary-100 bg-white/90 px-5 py-4 sm:min-w-64 sm:text-right">
          <p className="text-caption font-medium text-gray-500">Doanh thu dự kiến</p>
          <p className="mt-1 text-3xl font-bold tracking-tight text-primary-700">{formatVnd(point.predicted)}</p>
          <p className="text-caption text-gray-500">VND trong ngày</p>
        </div>
      </div>

      <div className="relative mt-5 flex flex-wrap items-center gap-2 text-caption text-gray-600">
        <span className="rounded-full bg-primary-100 px-2.5 py-1 font-medium text-primary-700">Dự báo 1 ngày</span>
        {modelVersion && <span>Model {modelVersion}</span>}
      </div>
    </Card>
  );
}
