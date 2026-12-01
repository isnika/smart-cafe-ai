// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OrderDeliveryInfo } from './OrderDeliveryInfo';

afterEach(cleanup);

const delivery = (overrides = {}) => ({
  orderId: 42,
  orderCode: 'SC000042',
  fulfillmentType: 'Delivery' as const,
  deliveryName: null,
  deliveryPhone: null,
  deliveryAddress: null,
  deliveryNote: null,
  ...overrides,
});

describe('OrderDeliveryInfo', () => {
  it('hiển thị trạng thái thiếu toàn bộ và chỉ hiển thị field đã lưu khi thiếu một phần', () => {
    const { rerender } = render(<OrderDeliveryInfo info={delivery()} />);

    expect(screen.getByText('Chưa có thông tin giao hàng')).toBeTruthy();
    expect(screen.queryByText('Tên người nhận')).toBeNull();

    rerender(<OrderDeliveryInfo info={delivery({ deliveryPhone: '0900000042', deliveryAddress: 'Tầng 99, đường Rất Dài' })} />);
    expect(screen.getByText('0900000042')).toBeTruthy();
    expect(screen.getByText('Tầng 99, đường Rất Dài')).toBeTruthy();
    expect(screen.queryByText('Tên người nhận')).toBeNull();
    expect(screen.queryByText('Ghi chú giao hàng')).toBeNull();
  });

  it('ẩn với đơn không giao hàng và không giữ dữ liệu khi đổi sang đơn khác', () => {
    const { rerender } = render(<OrderDeliveryInfo info={delivery({ deliveryName: 'Người nhận A' })} />);
    expect(screen.getByText('Người nhận A')).toBeTruthy();

    rerender(<OrderDeliveryInfo info={{ ...delivery({ orderId: 43, orderCode: 'SC000043', deliveryName: 'Người nhận B' }), fulfillmentType: 'Pickup' }} />);
    expect(screen.queryByText('Người nhận A')).toBeNull();
    expect(screen.queryByText('Người nhận B')).toBeNull();
    expect(screen.queryByText('Thông tin giao hàng')).toBeNull();
  });
});
