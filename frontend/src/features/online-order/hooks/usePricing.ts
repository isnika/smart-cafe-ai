import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/features/auth/store';
import { calcSubTotal, countItems, toOrderLines } from '@/features/dine-in/cart';
import { engagementApi, storeApi } from '@/shared/api';
import { LOYALTY_STAMPS_PER_REWARD } from '@/shared/types';
import { onlineBranchBlock } from '../branch-policy';
import { syncOnlineCart } from '../cart-sync';
import { isVoucherEnabled } from '../config';
import { describeOnlineError } from '../errors';
import { calcTotals, pickRewardPreview } from '../pricing';
import { useOnlineCartStore } from '../store';
import { loadOnlineCartSession } from '../cart-session';

/** Chi nhánh phục vụ đơn Online (GET /branches/{id}, công khai): phí giao hàng, accepts_online_orders, delivery_radius_km. */
export function useOnlineBranch(enabled: boolean) {
  const branchId = useOnlineCartStore((s) => s.branchId);
  return useQuery({
    queryKey: ['store', 'branch', branchId],
    enabled: enabled && branchId !== null,
    queryFn: () => storeApi.getBranch(branchId!),
  });
}

/**
 * Nguồn sự thật DUY NHẤT cho tiền của luồng Online: giỏ hàng và checkout cùng gọi hook này.
 * Đã đăng nhập → tạm tính (sub_total) đọc từ pricing◇ của GIỎ SERVER (đồng bộ giỏ rồi GET /carts/current);
 * chưa đăng nhập → chỉ tạm tính để hiển thị. FE không gửi bất kỳ số tiền nào lên server.
 * Hỗ trợ đồng thời đổi 10 tem loyalty (miễn giá gốc 1 ly) và mã khuyến mãi (áp trên sub_total - item_discount).
 */
export function useOnlinePricing() {
  const fulfillmentType = useOnlineCartStore((s) => s.fulfillmentType);
  const branchId = useOnlineCartStore((s) => s.branchId);
  const lines = useOnlineCartStore((s) => s.lines);
  const voucherCode = useOnlineCartStore((s) => s.voucherCode);
  const redeemReward = useOnlineCartStore((s) => s.redeemReward);
  const rewardLineKey = useOnlineCartStore((s) => s.rewardLineKey);
  const delivery = useOnlineCartStore((s) => s.delivery);
  const syncStatus = useOnlineCartStore((s) => s.syncStatus);
  const userId = useAuthStore((s) => s.user?.id);
  const roleName = useAuthStore((s) => s.roleName);

  const isDelivery = fulfillmentType === 'Delivery';
  const signedIn = !!userId && roleName === 'Customer';

  const branch = useOnlineBranch(branchId !== null && fulfillmentType !== null && lines.length > 0);
  const destination =
    delivery && typeof delivery.latitude === 'number' && typeof delivery.longitude === 'number'
      ? { latitude: delivery.latitude, longitude: delivery.longitude }
      : null;
  const branchBlock = branch.data && fulfillmentType ? onlineBranchBlock(branch.data, { fulfillmentType, destination }) : null;

  const useServerCart = signedIn && syncStatus === 'ready' && branchId !== null && fulfillmentType !== null && lines.length > 0 && !branchBlock && branch.isSuccess;
  const cart = useQuery({
    queryKey: ['online-cart', userId, branchId, fulfillmentType, JSON.stringify(toOrderLines(lines))],
    enabled: useServerCart,
    // Đồng bộ giỏ là thao tác reconcile (GET rồi PUT/DELETE/POST theo trạng thái hiện tại), có thể chạy lại an toàn sau 5xx tạm thời.
    retry: (failureCount, error) => failureCount < 1 && isTransientServerError(error),
    retryDelay: 500,
    staleTime: 0,
    queryFn: () => syncOnlineCart({ fulfillmentType: fulfillmentType!, branchId: branchId!, lines, userId }),
  });

  const loyalty = useQuery({
    queryKey: ['engagement', 'loyalty', userId],
    enabled: signedIn && lines.length > 0,
    queryFn: () => engagementApi.getLoyaltySummary(),
    staleTime: 30_000,
    retry: false,
  });

  const subTotal = cart.data?.pricing?.subTotal ?? calcSubTotal(lines);
  const currentStamps = loyalty.data?.currentStamps ?? 0;
  const rewardPreview = pickRewardPreview(lines, cart.data?.items, rewardLineKey);
  const canRedeemReward = signedIn && currentStamps >= LOYALTY_STAMPS_PER_REWARD && rewardPreview !== null;
  const effectiveRedeemReward = redeemReward && canRedeemReward;
  const itemDiscount = effectiveRedeemReward ? rewardPreview!.unitPrice : 0;
  const voucherOrderAmount = Math.max(0, subTotal - itemDiscount);

  const voucherOn = isVoucherEnabled();
  const canValidateVoucher = voucherOn && signedIn && !!voucherCode && branchId !== null && fulfillmentType !== null && subTotal > 0;
  const voucher = useQuery({
    queryKey: ['engagement', 'voucher', userId, branchId, voucherCode, fulfillmentType, voucherOrderAmount],
    enabled: canValidateVoucher,
    queryFn: () =>
      engagementApi.validateVoucher({
        code: voucherCode!,
        branchId: branchId!,
        fulfillmentType: fulfillmentType!,
        subTotal: voucherOrderAmount,
        ...(userId ? { userId } : {}),
      }),
    staleTime: 0,
    retry: false,
  });

  const availableVouchers = useQuery({
    queryKey: ['engagement', 'vouchers-available', userId, branchId, fulfillmentType],
    enabled: voucherOn && signedIn && branchId !== null && fulfillmentType !== null && lines.length > 0,
    queryFn: () =>
      engagementApi.listAvailableVouchers({
        branchId: branchId!,
        fulfillmentType: fulfillmentType!,
      }),
    staleTime: 30_000,
    retry: false,
  });

  const quote = canValidateVoucher ? voucher.data : undefined;
  const serverFee = cart.data?.pricing?.deliveryFee;
  const totals = calcTotals({
    subTotal,
    itemDiscount,
    voucherDiscount: quote?.valid ? quote.discountAmount : 0,
    deliveryFee: isDelivery ? (serverFee ?? branch.data?.deliveryFee ?? 0) : 0,
  });
  const retryCart = () => {
    if (syncStatus === 'error' && userId) void loadOnlineCartSession(userId);
    else void cart.refetch();
  };

  let voucherMessage: string | null = null;
  if (voucherOn && voucherCode) {
    if (!signedIn) {
      voucherMessage = 'Vui lòng đăng nhập tài khoản khách hàng để áp dụng mã khuyến mãi.';
    } else if (branchId === null) {
      voucherMessage = 'Vui lòng chọn chi nhánh trước khi áp dụng mã khuyến mãi.';
    } else if (fulfillmentType === null) {
      voucherMessage = 'Vui lòng chọn cách nhận món trước khi áp dụng mã khuyến mãi.';
    } else if (voucher.isError) {
      voucherMessage = describeOnlineError(voucher.error).message;
    } else if (quote && !quote.valid) {
      voucherMessage = quote.message ?? 'Mã giảm giá không hợp lệ';
    }
  }

  return {
    fulfillmentType,
    branchId,
    lines,
    itemCount: countItems(lines),
    totals,
    /** Mã đang được dùng thật (hợp lệ); null nếu chưa nhập, đang kiểm tra hoặc không hợp lệ. */
    appliedCode: quote?.valid ? voucherCode : null,
    voucherDiscount: totals.voucherDiscount,
    voucherMessage,
    voucherChecking: canValidateVoucher && voucher.isFetching,
    refetchVoucher: () => { if (canValidateVoucher) void voucher.refetch(); },
    voucherOrderAmount,
    availableVouchers: availableVouchers.data ?? [],
    availableVouchersLoading: voucherOn && signedIn && branchId !== null && fulfillmentType !== null && availableVouchers.isFetching,
    loyalty: {
      signedIn,
      currentStamps,
      isLoading: signedIn && loyalty.isPending,
      isError: signedIn && loyalty.isError,
      refetch: () => { void loyalty.refetch(); },
      canRedeem: canRedeemReward,
      redeemReward: effectiveRedeemReward,
      rewardLineKey,
      rewardPreview,
    },
    /** false khi còn thiếu dữ liệu để tính tổng (đang tải chi nhánh / đồng bộ giỏ / kiểm tra mã) hoặc chi nhánh không phục vụ → chặn bấm tiếp. */
    ready:
      (branchId === null || fulfillmentType === null || branch.isSuccess) &&
      (!signedIn || syncStatus === 'ready') &&
      !branchBlock &&
      (!useServerCart || cart.isSuccess) &&
      !(canValidateVoucher && voucher.isFetching),
    /** Chi nhánh không nhận đơn Online / không giao hàng / ngoài phạm vi → thông báo cho khách. */
    branchBlock,
    /** Lỗi đồng bộ giỏ server (vd 422 OUT_OF_STOCK) → thông báo nghiệp vụ. */
    cartError: signedIn && syncStatus === 'error' ? 'Không thể tải hoặc hợp nhất giỏ hàng. Vui lòng thử lại.' : cart.isError ? describeOnlineError(cart.error).message : null,
    retryCart,
    feeError: isDelivery && branch.isError,
    refetchFee: branch.refetch,
  };
}

function isTransientServerError(error: unknown): boolean {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' && (error.status === 0 || error.status >= 500);
}
