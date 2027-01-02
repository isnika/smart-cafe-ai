import { DINE_IN_BRANCH_ID } from '@/features/dine-in/config';

/** Fallback legacy for saved carts; online ordering requires an explicit branch selection. */
export const ONLINE_BRANCH_ID = DINE_IN_BRANCH_ID;

/**
 * Chế độ mock (VITE_USE_MOCK=true). Đọc tại thời điểm gọi (không cache) để test dùng được vi.stubEnv.
 */
export const isMockMode = (): boolean => import.meta.env.VITE_USE_MOCK === 'true';

/** Voucher đã tích hợp đầy đủ với Engagement Service trên cả chế độ thật và mock. */
export const isVoucherEnabled = (): boolean => true;
