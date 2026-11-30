import { Navigate } from "react-router-dom";
import { useAuthStore } from "@/features/auth/store";
import { CashierTab } from "@/features/cashier/components/CashierTab";
import { staffWorkRoleFromRaw } from "@/shared/lib/staff-role";

/** Thu ngân làm việc tại quầy; phục vụ và pha chế được chuyển thẳng tới hàng đợi riêng. */
export default function StaffDashboardPage() {
  const roleNameRaw = useAuthStore((state) => state.roleNameRaw);
  const workRole = staffWorkRoleFromRaw(roleNameRaw);

  if (workRole !== "cashier") return <Navigate to="/staff/queue" replace />;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-caption text-gray-500">Thu ngân / Giao dịch</p>
        <h1 className="text-h2 text-gray-900">Quầy thu ngân</h1>
        <p className="mt-1 text-body text-gray-600">
          Quản lý giao dịch, bàn và phiên bàn tại quầy.
        </p>
      </div>
      <CashierTab />
    </div>
  );
}
