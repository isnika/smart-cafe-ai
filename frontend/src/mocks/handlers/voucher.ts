import { http, HttpResponse } from 'msw';
import type { ValidateVoucherInput, VoucherValidation } from '@/shared/types';
import { fail, guarded, readJson, url } from '../utils';

/**
 * Quy tắc voucher duy nhất của mock: GIAM10 = -10%, tối đa 30k, đơn tối thiểu 50k.
 * Dùng chung cho POST /engagement/vouchers/validate (xem trước ở giỏ hàng) và POST /orders-svc/orders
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

export const voucherHandlers = [
  // POST /vouchers/validate (Gateway path thật) & legacy /engagement/vouchers/validate
  http.post(url('/vouchers/validate'), handleValidate),
  http.post(url('/engagement/vouchers/validate'), handleValidate),
];
