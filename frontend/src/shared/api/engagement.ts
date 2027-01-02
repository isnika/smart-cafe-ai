import type {
  FulfillmentType,
  LoyaltyCard,
  LoyaltyTransaction,
  Notification,
  Page,
  PageParams,
  ProductReview,
  ReviewStatus,
  ValidateVoucherInput,
  Voucher,
  VoucherValidation,
} from '@/shared/types';
import { http } from './http';

// Loyalty uses the gateway's /api/v1/loyalty routes. The response is the card itself.
export const getLoyaltySummary = () => http.get<LoyaltyCard>('/loyalty/me');
export const getLoyaltyTransactions = async (page = 1, size = 20): Promise<Page<LoyaltyTransaction>> => {
  const { data, meta } = await http.getWithMeta<LoyaltyTransaction[]>('/loyalty/me/transactions', { query: { page, size } });
  return { items: data, total: meta?.total ?? data.length, page: meta?.page ?? page, pageSize: meta?.size ?? size };
};

export const VOUCHER_REASON_MESSAGE: Record<string, string> = {
  VOUCHER_NOT_FOUND: 'Mã giảm giá không tồn tại',
  VOUCHER_INACTIVE: 'Mã giảm giá hiện không còn hoạt động',
  VOUCHER_OUTSIDE_PERIOD: 'Mã giảm giá chưa đến hạn hoặc đã hết hạn',
  VOUCHER_BRANCH_MISMATCH: 'Mã giảm giá không áp dụng tại chi nhánh này',
  VOUCHER_FULFILLMENT_MISMATCH: 'Mã giảm giá không áp dụng cho hình thức nhận hàng này',
  VOUCHER_MIN_ORDER_AMOUNT: 'Đơn hàng chưa đạt giá trị tối thiểu để áp dụng mã',
  VOUCHER_TOTAL_LIMIT: 'Mã giảm giá đã hết lượt sử dụng',
  VOUCHER_USER_LIMIT: 'Bạn đã dùng hết lượt cho mã giảm giá này',
  VOUCHER_ZERO_DISCOUNT: 'Mã giảm giá không áp dụng được cho đơn hàng này',
};

const numOr = (value: unknown, fallback: number): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const optNum = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

const normalizeVoucher = (raw: Voucher): Voucher => ({
  ...raw,
  discountValue: numOr(raw.discountValue, 0),
  maxDiscountAmount: optNum(raw.maxDiscountAmount),
  minOrderAmount: numOr(raw.minOrderAmount, 0),
  usageLimitTotal: optNum(raw.usageLimitTotal),
  usageLimitPerUser: numOr(raw.usageLimitPerUser, 1),
  usedCount: numOr(raw.usedCount, 0),
});

export interface ListAvailableVouchersParams {
  branchId?: number;
  fulfillmentType?: FulfillmentType;
  orderAmount?: number;
}

// Voucher (Gateway routes /api/v1/vouchers/** → Engagement Service)
export const listAvailableVouchers = async (params: ListAvailableVouchersParams = {}): Promise<Voucher[]> => {
  const list = await http.get<Voucher[]>('/vouchers/available', {
    query: {
      branch_id: params.branchId,
      fulfillment_type: params.fulfillmentType,
      order_amount: params.orderAmount !== undefined ? Math.max(0, Math.round(params.orderAmount)) : undefined,
    },
  });
  return Array.isArray(list) ? list.map(normalizeVoucher) : [];
};

export const validateVoucher = async (input: ValidateVoucherInput): Promise<VoucherValidation> => {
  const res = await http.post<VoucherValidation>(
    '/vouchers/validate',
    {
      code: input.code,
      branchId: input.branchId,
      fulfillmentType: input.fulfillmentType,
      orderAmount: Math.max(0, Math.round(input.subTotal)),
    },
    { snake: true },
  );
  const discountAmount = Number(res.discountAmount ?? 0);
  const message = res.message ?? (res.reason ? (VOUCHER_REASON_MESSAGE[res.reason] ?? 'Mã giảm giá không hợp lệ') : null);
  return { ...res, discountAmount: Number.isFinite(discountAmount) ? discountAmount : 0, message };
};

// Notification
export const listNotifications = async (params: PageParams & { type?: string; unreadOnly?: boolean } = {}): Promise<Page<Notification>> => {
  const page = params.page ?? 1;
  const size = params.pageSize ?? 20;
  const { data, meta } = await http.getWithMeta<Notification[]>('/notifications/me', {
    query: { page, size, type: params.type, is_read: params.unreadOnly ? false : undefined, sort: 'created_at,desc' },
  });
  return { items: data ?? [], total: meta?.total ?? data?.length ?? 0, page: meta?.page ?? page, pageSize: meta?.size ?? size };
};
export const markNotificationRead = (id: number) => http.patch<{ id: number; isRead: boolean }>(`/notifications/${id}/read`, { is_read: true });
export const markAllNotificationsRead = () => http.post<{ updatedCount: number }>('/notifications/read-all');

export async function listProductReviews(productId: number, page = 1, signal?: AbortSignal): Promise<Page<ProductReview>> {
  const size = 5;
  const { data, meta } = await http.getWithMeta<ProductReview[]>('/reviews', { query: { product_id: productId, page, size }, auth: false, signal });
  return { items: data ?? [], total: meta?.total ?? 0, page: meta?.page ?? page, pageSize: meta?.size ?? size };
}

export async function listMyReviews(signal?: AbortSignal): Promise<ProductReview[]> {
  const all: ProductReview[] = [];
  let page = 1;
  for (;;) {
    const { data, meta } = await http.getWithMeta<ProductReview[]>('/reviews/me', { query: { page, size: 100 }, signal });
    const items = data ?? [];
    all.push(...items);
    if (items.length === 0 || all.length >= (meta?.total ?? all.length)) return all;
    page++;
  }
}

export const createReview = (input: { orderItemId: number; productId: number; rating: number; comment: string | null }) =>
  http.post<ProductReview>('/reviews', input, { snake: true });

export async function listAdminReviews(page: number, status?: ReviewStatus, signal?: AbortSignal): Promise<Page<ProductReview>> {
  const size = 20;
  const { data, meta } = await http.getWithMeta<ProductReview[]>('/reviews/admin', { query: { page, size, status }, signal });
  return { items: data ?? [], total: meta?.total ?? 0, page: meta?.page ?? page, pageSize: meta?.size ?? size };
}
export const moderateReview = (id: number, status: 'Approved' | 'Hidden') => http.patch<ProductReview>(`/reviews/${id}/status`, { status });
