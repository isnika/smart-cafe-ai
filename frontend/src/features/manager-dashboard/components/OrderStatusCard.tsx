import { ORDER_STATUS_VALUES } from '@/shared/api/order-me.types';
import type { OrderStatus } from '@/shared/types';
import { Card } from '@/shared/ui';
import { STATUS_LABEL } from '@/features/order-queue/status';

interface StatusCount {
  status: OrderStatus;
  count: number;
}

export function OrderStatusCard({ statuses, total }: { statuses: StatusCount[]; total: number }) {
  const rows = ORDER_STATUS_VALUES.map((status) => ({
    status,
    count: statuses.find((item) => item.status === status)?.count ?? 0,
  })).filter((row) => row.count > 0);

  return (
    <Card padding="md">
      <h3 className="mb-3 text-body font-medium text-gray-700">Theo trạng thái</h3>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 py-8 text-center text-gray-500">Chưa có đơn trong khoảng thời gian này</p>
      ) : (
        <section aria-label="Phân bổ trạng thái đơn">
          <ul className="space-y-2">
            {rows.map(({ status, count }) => {
              const ratio = total > 0 ? count / total : 0;
              return (
                <li key={status}>
                  <div className="flex items-baseline justify-between gap-3 text-body">
                    <span className="text-gray-800">{STATUS_LABEL[status]}</span>
                    <span className="shrink-0 text-gray-600">
                      <strong className="text-gray-900">{count}</strong> đơn · {Math.round(ratio * 100)}%
                    </span>
                  </div>
                  <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-gray-100">
                    <div className="h-full rounded-full bg-primary-500" style={{ width: `${ratio * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </Card>
  );
}
