import { http, HttpResponse } from 'msw';
import type { LoyaltyCard, ValidateVoucherInput, VoucherValidation } from '@/shared/types';
import { db, nowNaive } from '../db';
import { fail, guarded, guardedV1, ok, readJson, url } from '../utils';
import { accountFromRequest } from './identity';

export function ensureMockLoyaltyCard(userId: string): LoyaltyCard {
  let card = db.loyaltyCards[userId];
  if (!card) {
    card = {
      id: Object.keys(db.loyaltyCards).length + 1,
      userId,
      currentStamps: 0,
      lifetimeStampsEarned: 0,
      totalRedeemedCups: 0,
      availableRewards: 0,
      version: 1,
      updatedAt: nowNaive(),
    };
    db.loyaltyCards[userId] = card;
  }
  card.availableRewards = Math.floor(Math.max(0, card.currentStamps) / 10);
  return card;
}

/**
 * Quy tắc voucher duy nhất của mock: GIAM10 = -10%, tối đa 30k, đơn tối thiểu 50k.
 * Dùng chung cho POST /vouchers/validate (xem trước ở giỏ hàng) và POST /orders
 * (server tính lại khi tạo đơn) để hai nơi không bao giờ lệch nhau.
 */
export function evaluateVoucher(code: string, net: number): VoucherValidation {
  if (code.trim().toUpperCase() !== 'GIAM10') {
    return { valid: false, discountAmount: 0, reason: 'NOT_FOUND', message: 'Mã giảm giá không tồn tại' };
  }
  if (net < 50_000) {
    return { valid: false, discountAmount: 0, reason: 'MIN_ORDER', message: 'Đơn tối thiểu 50.000đ để dùng mã GIAM10' };
  }
  return { valid: true, discountAmount: Math.min(Math.round(net * 0.1), 30_000) };
}

const handleValidate = guarded(async ({ request }) => {
  const input = await readJson<Partial<ValidateVoucherInput & { order_amount?: number; orderAmount?: number; sub_total?: number }>>(request);
  const amount = input.order_amount ?? input.orderAmount ?? input.subTotal ?? input.sub_total;
  if (!input.code?.trim()) fail(400, 'VALIDATION_ERROR', 'Thiếu mã giảm giá');
  if (!Number.isFinite(amount) || (amount ?? 0) < 0) fail(400, 'VALIDATION_ERROR', 'order_amount không hợp lệ');
  return HttpResponse.json(evaluateVoucher(input.code, amount!));
});

const handleAvailable = guardedV1(({ request }) => {
  const sp = new URL(request.url).searchParams;
  const branchParam = sp.get('branch_id');
  const branchId = branchParam ? Number(branchParam) : null;
  const fulfillment = sp.get('fulfillment_type');
  const amountParam = sp.get('order_amount');
  const amount = amountParam !== null ? Number(amountParam) : null;

  const list = db.vouchers.filter((v) => {
    if (v.status !== 'Active') return false;
    if (branchId !== null && v.branchId !== null && v.branchId !== undefined && v.branchId !== branchId) return false;
    if (fulfillment && v.applicableFulfillment !== 'All' && v.applicableFulfillment !== fulfillment) return false;
    if (amount !== null && amount < v.minOrderAmount) return false;
    return true;
  });
  return ok(list);
});

const handleLoyaltyMe = guardedV1(({ request }) => {
  const account = accountFromRequest(request);
  if (!account) fail(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập.');
  if (account.roleName !== 'Customer') fail(403, 'FORBIDDEN', 'Chỉ khách hàng mới có thẻ tích tem.');
  return ok(ensureMockLoyaltyCard(account.id));
});

export const voucherHandlers = [
  // Loyalty & Voucher (Gateway paths thật) + legacy /engagement/vouchers/validate
  http.get(url('/loyalty/me'), handleLoyaltyMe),
  http.get(url('/vouchers/available'), handleAvailable),
  http.post(url('/vouchers/validate'), handleValidate),
  http.post(url('/engagement/vouchers/validate'), handleValidate),
];
