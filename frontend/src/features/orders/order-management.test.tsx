// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/features/auth/store';
import { db } from '@/mocks/db';
import { handlers } from '@/mocks/handlers';
import { MOCK_PASSWORD, resetAuthMock } from '@/mocks/handlers/identity';
import { configureHttp, identityApi } from '@/shared/api';
import type { OrderDetail } from '@/shared/types';
import { resetWorld } from '@/test/helpers';
import { polyfillDialog, renderApp } from '@/test/renderApp';

const server = setupServer(...handlers);
beforeAll(() => {
  server.listen();
  polyfillDialog();
  configureHttp({ getToken: () => useAuthStore.getState().accessToken });
});
afterAll(() => server.close());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
beforeEach(async () => {
  resetWorld();
  resetAuthMock();
});

function seedOrder(overrides: Partial<OrderDetail> = {}): OrderDetail {
  const order: OrderDetail = {
    id: 501,
    orderCode: 'SC501TEST',
    userId: 'u-customer',
    branchId: 1,
    orderSource: 'Online',
    fulfillmentType: 'Delivery',
    deliveryName: 'Nguyễn Văn A',
    deliveryPhone: '0901234567',
    deliveryAddress: '123 Nguyễn Huệ, Q1',
    subTotal: 50_000,
    itemDiscountAmount: 0,
    voucherDiscountAmount: 0,
    deliveryFee: 15_000,
    vatAmount: 4_815,
    finalAmount: 65_000,
    status: 'Preparing',
    paymentStatus: 'Unpaid',
    version: 3,
    createdAt: '2027-01-02T07:00:00Z',
    updatedAt: '2027-01-02T07:10:00Z',
    items: [
      {
        id: 1,
        orderId: 501,
        productId: 1,
        variantId: 1,
        productName: 'Cà phê sữa đá',
        variantName: 'M',
        quantity: 1,
        unitPrice: 50_000,
        optionsUnitTotal: 0,
        discountAmount: 0,
        isRewardItem: false,
        lineTotal: 50_000,
        options: [],
      },
    ],
    statusHistory: [
      { id: 1, orderId: 501, fromStatus: null, status: 'Pending', changedBy: 'u-customer', note: 'Tạo đơn', createdAt: '2027-01-02T07:00:00Z' },
      { id: 2, orderId: 501, fromStatus: 'Pending', status: 'Confirmed', changedBy: 'usr_staff_001', note: 'Nhân viên xác nhận', createdAt: '2027-01-02T07:05:00Z' },
      { id: 3, orderId: 501, fromStatus: 'Confirmed', status: 'Preparing', changedBy: 'usr_barista_001', note: 'Pha chế bắt đầu làm', createdAt: '2027-01-02T07:10:00Z' },
    ],
    ...overrides,
  };
  db.orders.push(order);
  return order;
}

describe('Quản lý đơn hàng (/manager/orders & /admin/orders)', () => {
  it('Manager đăng nhập và mở trang /manager/orders vẫn có nút chuyển trạng thái', async () => {
    seedOrder({ id: 502, orderCode: 'SC502MGR', status: 'Pending', version: 1 });
    const session = await identityApi.login({ identifier: 'manager@smartcafe.vn', password: MOCK_PASSWORD });
    useAuthStore.getState().applySession(session);

    renderApp('/manager/orders');

    expect(await screen.findByRole('heading', { name: /Quản lý đơn hàng/ })).toBeTruthy();
    expect(await screen.findByText('Tổng đơn')).toBeTruthy();
    expect(screen.getByPlaceholderText(/Tìm theo mã đơn hoặc số bàn/)).toBeTruthy();
    expect(await screen.findByText('#SC502MGR')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đã xác nhận' })).toBeTruthy();
  });

  it('Admin đăng nhập /admin/orders chỉ xem trạng thái cập nhật từ nhân viên/pha chế, không có nút đổi trạng thái', async () => {
    seedOrder();
    const session = await identityApi.login({ identifier: 'admin@smartcafe.vn', password: MOCK_PASSWORD });
    useAuthStore.getState().applySession(session);

    renderApp('/admin/orders');

    expect(await screen.findByRole('heading', { name: /Quản lý đơn hàng/ })).toBeTruthy();
    expect(await screen.findByLabelText('Chọn chi nhánh')).toBeTruthy();
    expect(await screen.findByText('#SC501TEST')).toBeTruthy();

    // Không có nút đổi trạng thái nhanh trong bảng (chỉ có nút Chi tiết)
    const row = screen.getByText('#SC501TEST').closest('tr')!;
    expect(within(row).getByText('Đang pha chế')).toBeTruthy();
    expect(within(row).getByRole('button', { name: /Chi tiết/ })).toBeTruthy();
    expect(within(row).queryByRole('button', { name: 'Sẵn sàng' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Đã xác nhận' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Đang pha chế' })).toBeNull();

    // Mở modal chi tiết: thấy lịch sử cập nhật trạng thái từ nhân viên/pha chế nhưng không có nút chuyển/huỷ đơn
    fireEvent.click(within(row).getByRole('button', { name: /Chi tiết/ }));
    expect(await screen.findByText('Lịch sử cập nhật trạng thái')).toBeTruthy();
    expect(screen.getByText(/Pha chế bắt đầu làm/)).toBeTruthy();
    expect(screen.getByText(/Chế độ chỉ xem/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Chuyển sang/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Huỷ \/ Từ chối đơn/ })).toBeNull();
  });
});
