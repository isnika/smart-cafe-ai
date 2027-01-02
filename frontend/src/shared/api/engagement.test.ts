import { http as mswHttp, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getLoyaltySummary, getLoyaltyTransactions, listAvailableVouchers, listNotifications, markNotificationRead, validateVoucher } from './engagement';
import { configureHttp } from './http';

const server = setupServer();
const url = (path: string) => `http://localhost/api${path}`;
beforeAll(() => server.listen());
afterAll(() => server.close());
afterEach(() => server.resetHandlers());
beforeEach(() => configureHttp({ getToken: () => 'customer-token', onUnauthorized: undefined, refresh: undefined }));

describe('Loyalty backend contract', () => {
  it('uses /loyalty/me with Bearer auth and reads the card directly from data', async () => {
    server.use(mswHttp.get(url('/loyalty/me'), ({ request }) => {
      expect(request.headers.get('Authorization')).toBe('Bearer customer-token');
      return HttpResponse.json({ success: true, data: {
        id: 1, user_id: 'customer-1', current_stamps: 12, lifetime_stamps_earned: 22,
        total_redeemed_cups: 1, available_rewards: 1, version: 2, updated_at: '2026-11-17T10:00:00Z',
      } });
    }));

    expect(await getLoyaltySummary()).toMatchObject({
      userId: 'customer-1', currentStamps: 12, lifetimeStampsEarned: 22, totalRedeemedCups: 1,
    });
  });

  it('reads history from the data array and keeps pagination from meta', async () => {
    server.use(mswHttp.get(url('/loyalty/me/transactions'), ({ request }) => {
      const query = new URL(request.url).searchParams;
      expect(Object.fromEntries(query)).toEqual({ page: '2', size: '5' });
      expect(request.headers.get('Authorization')).toBe('Bearer customer-token');
      return HttpResponse.json({ success: true, data: [{
        id: 10, user_id: 'customer-1', order_id: 3, transaction_type: 'Redeem', stamps: -10,
        balance_after: 2, created_at: '2026-11-17T10:00:00Z',
      }], meta: { page: 2, size: 5, total: 6 } });
    }));

    const result = await getLoyaltyTransactions(2, 5);
    expect(result).toMatchObject({ total: 6, page: 2, pageSize: 5 });
    expect(result.items).toEqual([expect.objectContaining({
      transactionType: 'Redeem', stamps: -10, balanceAfter: 2, orderId: 3,
    })]);
  });

  it('accepts an empty transaction list for a new member', async () => {
    server.use(mswHttp.get(url('/loyalty/me/transactions'), () => HttpResponse.json({
      success: true, data: [], meta: { page: 1, size: 20, total: 0 },
    })));
    expect(await getLoyaltyTransactions()).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
  });

  it('preserves authentication errors instead of treating them as an empty card', async () => {
    server.use(mswHttp.get(url('/loyalty/me'), () => HttpResponse.json({
      success: false, error: { code: 'UNAUTHORIZED', message: 'Vui lòng đăng nhập.' },
    }, { status: 401 })));
    await expect(getLoyaltySummary()).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });
});

describe('customer notifications API', () => {
  it('requests order notifications with the API pagination and unread filter', async () => {
    server.use(mswHttp.get('http://localhost/api/notifications/me', ({ request }) => {
      const query = new URL(request.url).searchParams;
      expect(Object.fromEntries(query)).toEqual({ page: '2', size: '5', type: 'order_status', is_read: 'false', sort: 'created_at,desc' });
      return HttpResponse.json({ success: true, data: [{ id: 7, is_read: false, data: { order_id: 9, status: 'Preparing' } }], meta: { page: 2, size: 5, total: 8 } });
    }));
    const result = await listNotifications({ page: 2, pageSize: 5, type: 'order_status', unreadOnly: true });
    expect(result.total).toBe(8);
    expect(result.items[0]).toMatchObject({ id: 7, isRead: false, data: { orderId: 9, status: 'Preparing' } });
  });
  it('uses PATCH with the required read state', async () => {
    server.use(mswHttp.patch('http://localhost/api/notifications/7/read', async ({ request }) => {
      expect(await request.json()).toEqual({ is_read: true });
      return HttpResponse.json({ success: true, data: { id: 7, is_read: true } });
    }));
    expect(await markNotificationRead(7)).toEqual({ id: 7, isRead: true });
  });
});

describe('Voucher backend contract', () => {
  it('fetches available vouchers with snake_case query params and normalizes decimal strings', async () => {
    server.use(mswHttp.get(url('/vouchers/available'), ({ request }) => {
      const query = new URL(request.url).searchParams;
      expect(Object.fromEntries(query)).toEqual({ branch_id: '1', fulfillment_type: 'Delivery' });
      return HttpResponse.json({
        success: true,
        data: [{
          id: 5,
          code: 'CHAOBANMOI',
          name: 'Giảm 20.000đ',
          discount_type: 'Fixed',
          discount_value: '20000',
          max_discount_amount: '20000',
          min_order_amount: '50000',
          branch_id: null,
          applicable_fulfillment: 'All',
          starts_at: '2025-01-01T00:00:00Z',
          ends_at: '2027-12-31T23:59:59Z',
          usage_limit_total: 100,
          usage_limit_per_user: 1,
          used_count: 3,
          status: 'Active',
          created_at: '2025-01-01T00:00:00Z',
        }],
      });
    }));

    const list = await listAvailableVouchers({ branchId: 1, fulfillmentType: 'Delivery' });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      code: 'CHAOBANMOI',
      discountValue: 20_000,
      maxDiscountAmount: 20_000,
      minOrderAmount: 50_000,
      usageLimitPerUser: 1,
    });
  });

  it('validates voucher with snake_case body and maps backend reason codes to Vietnamese messages', async () => {
    server.use(mswHttp.post(url('/vouchers/validate'), async ({ request }) => {
      expect(await request.json()).toEqual({
        code: 'CHAOBANMOI',
        branch_id: 1,
        fulfillment_type: 'Delivery',
        order_amount: 29_000,
      });
      return HttpResponse.json({
        success: true,
        data: { valid: false, discount_amount: '0', reason: 'VOUCHER_MIN_ORDER_AMOUNT', voucher: { id: 5, code: 'CHAOBANMOI', name: 'Giảm 20k' } },
      });
    }));

    const result = await validateVoucher({ code: 'CHAOBANMOI', branchId: 1, fulfillmentType: 'Delivery', subTotal: 29_000 });
    expect(result).toMatchObject({
      valid: false,
      discountAmount: 0,
      reason: 'VOUCHER_MIN_ORDER_AMOUNT',
      message: 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã',
    });
  });
});
