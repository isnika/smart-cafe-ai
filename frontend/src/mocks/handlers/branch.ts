import { http, HttpResponse } from 'msw';
import type { Branch } from '@/shared/types';
import { BRANCH_ID, DELIVERY_FEE } from '../fixtures';
import { fail, guarded, url } from '../utils';

export const MOCK_BRANCH: Branch = {
  id: BRANCH_ID,
  code: 'B1',
  name: 'Chi nhánh 1 (mock)',
  address: 'Địa chỉ mock',
  timezone: 'Asia/Ho_Chi_Minh',
  acceptsOnlineOrders: true,
  deliveryRadiusKm: 5,
  deliveryFee: DELIVERY_FEE, // cùng nguồn với phí mà POST /orders tính cho đơn Delivery
  status: 'Active',
};

export const MOCK_BRANCHES: Branch[] = [
  MOCK_BRANCH,
  {
    id: 2,
    code: 'SC-Q3',
    name: 'Smart Café Quận 3',
    address: '45 Võ Văn Tần, Quận 3, TP. HCM',
    timezone: 'Asia/Ho_Chi_Minh',
    acceptsOnlineOrders: true,
    deliveryRadiusKm: 5,
    deliveryFee: DELIVERY_FEE,
    status: 'Active',
  },
];

export const branchHandlers = [
  // GET /store/branches/:id  (công khai) – FE cần deliveryFee để hiển thị phí giao hàng
  http.get(
    url('/store/branches/:id'),
    guarded(({ params }) => {
      if (Number(params.id) !== MOCK_BRANCH.id) fail(404, 'BRANCH_NOT_FOUND', `Không có chi nhánh ${String(params.id)}`);
      return HttpResponse.json(MOCK_BRANCH);
    }),
  ),
];
