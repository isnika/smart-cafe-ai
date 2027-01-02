import { describe, expect, it } from 'vitest';
import { toOrderDetail } from '@/shared/api/order';
import { elapsedLabel, formatElapsedMinutes, itemCount } from './status';

describe('order-queue status helpers', () => {
  it('itemCount ưu tiên tổng quantity của items và fallback về itemCount từ backend summary', () => {
    expect(itemCount({ items: [{ quantity: 2 }, { quantity: 1 }] as never, itemCount: 99 })).toBe(3);
    expect(itemCount({ items: [], itemCount: 4 })).toBe(4);
    expect(itemCount({ items: [] })).toBe(0);

    const mapped = toOrderDetail({
      id: 101,
      orderCode: 'SC101',
      branchId: 1,
      orderSource: 'Online',
      fulfillmentType: 'Delivery',
      subTotal: 50000,
      itemDiscountAmount: 0,
      voucherDiscountAmount: 0,
      deliveryFee: 15000,
      vatAmount: 0,
      finalAmount: 65000,
      status: 'Confirmed',
      paymentStatus: 'Unpaid',
      version: 1,
      createdAt: '2027-01-02T07:00:00Z',
      updatedAt: '2027-01-02T07:00:00Z',
      item_count: 3,
    });
    expect(itemCount(mapped)).toBe(3);
  });

  it('formatElapsedMinutes & elapsedLabel giữ phút dưới 60p, sau 60p chuyển sang giờ và ngày', () => {
    expect(formatElapsedMinutes(0)).toBe('0 phút');
    expect(formatElapsedMinutes(40)).toBe('40 phút');
    expect(formatElapsedMinutes(59)).toBe('59 phút');
    expect(formatElapsedMinutes(60)).toBe('1 giờ');
    expect(formatElapsedMinutes(128)).toBe('2 giờ 8 phút');
    expect(formatElapsedMinutes(226)).toBe('3 giờ 46 phút');
    expect(formatElapsedMinutes(1026)).toBe('17 giờ 6 phút');
    expect(formatElapsedMinutes(1147)).toBe('19 giờ 7 phút');
    expect(formatElapsedMinutes(1440)).toBe('1 ngày');
    expect(formatElapsedMinutes(21196)).toBe('14 ngày 17 giờ');
    expect(formatElapsedMinutes(37509)).toBe('26 ngày 1 giờ');

    const now = Date.parse('2027-01-02T10:08:00Z');
    expect(elapsedLabel('2027-01-02T08:00:00Z', now)).toBe('2 giờ 8 phút');
    expect(elapsedLabel('2027-01-02T09:28:00Z', now)).toBe('40 phút');
  });
});
