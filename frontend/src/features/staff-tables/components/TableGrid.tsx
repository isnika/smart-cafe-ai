import { cn } from '@/shared/lib/cn';
import type { StaffTable, StaffTableSession } from '@/shared/api/staff-table.types';
import { Badge } from '@/shared/ui';
import { TABLE_STATUS_LABEL } from '../model';

export function TableGrid({
  tables,
  openSessions,
  statusLoadError,
}: {
  tables: readonly StaffTable[];
  openSessions?: readonly StaffTableSession[];
  statusLoadError?: boolean;
}) {
  return (
    <ul aria-label="Danh sách bàn" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {tables.map((t) => {
        const session = openSessions?.find((item) => item.tableId === t.id);
        const status = openSessions ? (session ? 'Occupied' : 'Empty') : null;
        const statusLabel = status
          ? TABLE_STATUS_LABEL[status]
          : statusLoadError
            ? 'Không tải được trạng thái'
            : 'Đang tải trạng thái';
        return (
          <li
            key={t.id}
            aria-label={`Bàn ${t.tableNumber}: ${statusLabel}${t.isActive ? '' : ', tạm ngưng'}`}
            className={cn(
              'space-y-1 rounded-lg border p-3',
              status === 'Occupied' ? 'border-warning/40 bg-warning-soft/40' : 'border-gray-200 bg-white',
              !t.isActive && 'border-dashed',
            )}
          >
            <p className="font-heading text-h4 text-gray-900">Bàn {t.tableNumber}</p>
            <div className="flex flex-wrap gap-1">
              <Badge tone={status === 'Occupied' ? 'warning' : status === 'Empty' ? 'success' : 'neutral'}>
                {statusLabel}
              </Badge>
              {!t.isActive && <Badge tone="neutral">Tạm ngưng</Badge>}
            </div>
            {session && <p className="text-caption text-gray-500">Phiên #{session.id}</p>}
          </li>
        );
      })}
    </ul>
  );
}
