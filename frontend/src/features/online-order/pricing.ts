import { buildLineKey, type DineInCartLine } from '@/features/dine-in/cart';
import type { QrCartItem } from '@/shared/api/order';
import type { OnlineFulfillment } from './store';

export interface OrderTotals {
  subTotal: number;
  /** Giảm giá món từ đổi 10 tem loyalty (miễn phí giá gốc 1 ly, không gồm topping). */
  itemDiscount: number;
  /** Giảm giá mã khuyến mãi (áp trên subTotal - itemDiscount). */
  voucherDiscount: number;
  /** Tổng giảm giá = itemDiscount + voucherDiscount, đã kẹp về [0, subTotal]. */
  discount: number;
  deliveryFee: number;
  total: number;
}

export interface RewardPreview {
  /** Key của dòng cục bộ trong giỏ (hoặc null nếu chỉ có dữ liệu server). */
  lineKey: string | null;
  productName: string;
  variantName: string;
  /** Giá gốc 1 ly được miễn phí khi đổi 10 tem (topping vẫn tính riêng). */
  unitPrice: number;
  /** Chỉ số dòng tương ứng trong giỏ server (0-based), hoặc null nếu chưa đồng bộ. */
  serverItemIndex: number | null;
}

/**
 * Cùng công thức với Order.finalAmount: subTotal - itemDiscount - voucherDiscount + deliveryFee.
 * Giỏ hàng và checkout đều gọi hàm này nên tổng tiền không thể lệch nhau.
 */
export function calcTotals(args: {
  subTotal: number;
  itemDiscount?: number;
  voucherDiscount?: number;
  /** Tương thích ngược với caller cũ truyền tổng giảm giá trực tiếp. */
  discount?: number;
  deliveryFee: number;
}): OrderTotals {
  const subTotal = Math.max(0, args.subTotal);
  const itemDiscount = Math.min(Math.max(0, args.itemDiscount ?? 0), subTotal);
  const remainingAfterItem = subTotal - itemDiscount;
  const rawVoucher = args.voucherDiscount !== undefined ? args.voucherDiscount : (args.discount ?? 0);
  const voucherDiscount = Math.min(Math.max(0, rawVoucher), remainingAfterItem);
  const discount = itemDiscount + voucherDiscount;
  const deliveryFee = Math.max(0, args.deliveryFee);
  return { subTotal, itemDiscount, voucherDiscount, discount, deliveryFee, total: subTotal - discount + deliveryFee };
}

export function sigOfServerCartItem(item: QrCartItem): string {
  return buildLineKey({
    variantId: item.variantId,
    note: item.note ?? undefined,
    options: item.options.map((o) => ({ optionId: o.optionId, quantity: o.quantity, optionName: '', extraPrice: 0 })),
  });
}

function matchesLineKey(item: QrCartItem, lineKey: string): boolean {
  const hashIdx = lineKey.lastIndexOf('#');
  if (hashIdx > 0) {
    const idPart = Number(lineKey.slice(hashIdx + 1));
    if (Number.isInteger(idPart) && idPart === item.id) return true;
    return sigOfServerCartItem(item) === lineKey.slice(0, hashIdx);
  }
  return sigOfServerCartItem(item) === lineKey;
}

/**
 * Dự đoán món & mức giảm (giá gốc 1 ly) khớp đúng quy tắc OrderService:
 * - Nếu khách chọn `rewardLineKey`: ưu tiên dòng đó.
 * - Ngược lại: chọn dòng có giá gốc dương thấp nhất (bằng nhau lấy dòng đầu tiên).
 */
export function pickRewardPreview(
  lines: readonly DineInCartLine[],
  serverItems?: readonly QrCartItem[],
  rewardLineKey?: string | null,
): RewardPreview | null {
  const candidates: RewardPreview[] = [];

  if (serverItems && serverItems.length > 0) {
    serverItems.forEach((item, index) => {
      const sig = sigOfServerCartItem(item);
      const matchedLine =
        lines.find((l) => l.key === `${sig}#${item.id}`)
        ?? lines.find((l) => l.key === sig)
        ?? lines.find((l) => l.variantId === item.variantId);
      const unitPrice = item.unitPrice !== null && item.unitPrice !== undefined ? item.unitPrice : (matchedLine?.unitPrice ?? 0);
      if (unitPrice <= 0) return;
      candidates.push({
        lineKey: matchedLine?.key ?? null,
        productName: item.productName ?? matchedLine?.productName ?? 'Đồ uống',
        variantName: item.variantName ?? matchedLine?.variantName ?? '',
        unitPrice,
        serverItemIndex: index,
      });
    });
  } else {
    for (const line of lines) {
      if (line.unitPrice <= 0) continue;
      candidates.push({
        lineKey: line.key,
        productName: line.productName,
        variantName: line.variantName,
        unitPrice: line.unitPrice,
        serverItemIndex: null,
      });
    }
  }

  if (candidates.length === 0) return null;
  if (rewardLineKey) {
    const picked = candidates.find((c) => c.lineKey === rewardLineKey);
    if (picked) return picked;
  }

  let best = candidates[0]!;
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i]!.unitPrice < best.unitPrice) best = candidates[i]!;
  }
  return best;
}

/** Ánh xạ dòng món khách chọn (local key) sang chỉ số 0-based trong `cart.items` trên server. */
export function resolveRewardItemIndex(serverItems: readonly QrCartItem[], rewardLineKey?: string | null): number | undefined {
  if (!rewardLineKey) return undefined;
  const idx = serverItems.findIndex((item) => matchesLineKey(item, rewardLineKey));
  return idx >= 0 ? idx : undefined;
}

export const FULFILLMENT_BADGE: Record<OnlineFulfillment, string> = {
  Delivery: 'Giao hàng',
  Pickup: 'Mang đi',
};
