// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/features/auth/store';
import { db } from '@/mocks/db';
import { handlers } from '@/mocks/handlers';
import { configureHttp } from '@/shared/api';
import type { OrderDetail } from '@/shared/types';
import { loginAs, resetWorld } from '@/test/helpers';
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
beforeEach(() => {
  resetWorld();
});

function makeOrder(id: number, orderCode: string, status: OrderDetail['status']): OrderDetail {
  return {
    id,
    orderCode,
    userId: 'u-customer',
    branchId: 1,
    orderSource: 'Online',
    fulfillmentType: 'Delivery',
    subTotal: 45_000,
    itemDiscountAmount: 0,
    voucherDiscountAmount: 0,
    deliveryFee: 15_000,
    vatAmount: 0,
    finalAmount: 60_000,
    status,
    paymentStatus: 'Unpaid',
    version: 1,
    createdAt: '2027-01-02T07:00:00Z',
    updatedAt: '2027-01-02T07:00:00Z',
    itemCount: 2,
    items: [],
    statusHistory: [],
  };
}

describe('OrderQueuePage — mở đơn theo task trạng thái khi nhấn', () => {
  it('Pha chế: mặc định ẩn thẻ đơn; nhấn Đã xác nhận chỉ hiện đơn Đã xác nhận; nhấn Đang pha chế chỉ hiện đơn Đang pha chế', async () => {
    db.orders.push(
      makeOrder(701, 'SCCONF701', 'Confirmed'),
      makeOrder(702, 'SCPREP702', 'Preparing'),
    );
    loginAs('Staff', { id: 'u-staff', branchId: 1, roleNameRaw: 'ROLE_BARISTA' });

    renderApp('/staff/queue');

    const confirmedSection = await screen.findByRole('region', { name: 'Đã xác nhận' });
    const preparingSection = await screen.findByRole('region', { name: 'Đang pha chế' });
    const confirmedBtn = await within(confirmedSection).findByRole('button', { name: /Đã xác nhận \(1\)/ });
    const preparingBtn = await within(preparingSection).findByRole('button', { name: /Đang pha chế \(1\)/ });

    // Mặc định chưa nhấn vào task nào -> chưa hiện thẻ đơn hàng
    expect(confirmedBtn.getAttribute('aria-expanded')).toBe('false');
    expect(preparingBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('#SCCONF701')).toBeNull();
    expect(screen.queryByText('#SCPREP702')).toBeNull();

    // Nhấn Đã xác nhận -> chỉ hiện đơn Đã xác nhận
    fireEvent.click(confirmedBtn);
    expect(confirmedBtn.getAttribute('aria-expanded')).toBe('true');
    expect(preparingBtn.getAttribute('aria-expanded')).toBe('false');
    expect(await within(confirmedSection).findByText('#SCCONF701')).toBeTruthy();
    expect(within(confirmedSection).getByText('2 món')).toBeTruthy();
    expect(screen.queryByText('#SCPREP702')).toBeNull();

    // Nhấn Đang pha chế -> đóng Đã xác nhận, chỉ hiện đơn Đang pha chế
    fireEvent.click(preparingBtn);
    expect(confirmedBtn.getAttribute('aria-expanded')).toBe('false');
    expect(preparingBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByText('#SCCONF701')).toBeNull();
    expect(await within(preparingSection).findByText('#SCPREP702')).toBeTruthy();

    // Nhấn lại Đang pha chế -> thu gọn lại
    fireEvent.click(preparingBtn);
    expect(preparingBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('#SCPREP702')).toBeNull();
  });
});
