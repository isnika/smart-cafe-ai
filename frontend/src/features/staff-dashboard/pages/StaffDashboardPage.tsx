import { Navigate } from 'react-router-dom';
import { CashierTab } from '@/features/cashier/components/CashierTab';
import { staffWorkRoleFromRaw } from '@/shared/lib/role-label';
import { useAuthStore } from '@/features/auth/store';

/** Thu ngân vào quầy; nhân viên phục vụ và pha chế làm việc từ hàng đợi đơn. */
export default function StaffDashboardPage() {
  const roleNameRaw = useAuthStore((state) => state.roleNameRaw);
  const workRole = staffWorkRoleFromRaw(roleNameRaw);

  if (workRole !== 'cashier') return <Navigate to="/staff/queue" replace />;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-caption text-gray-500">Thu ngân / Giao dịch</p>
        <h1 className="text-h2 text-gray-900">Quầy thu ngân</h1>
        <p className="mt-1 text-body text-gray-600">Quản lý thanh toán và giao dịch tại quầy.</p>
      </div>
      <CashierTab />
    </div>
  );
}
