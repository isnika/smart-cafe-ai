import { Gift } from 'lucide-react';
import type { DineInCartLine } from '@/features/dine-in/cart';
import { formatVnd } from '@/shared/lib';
import { cn } from '@/shared/lib/cn';
import { LOYALTY_STAMPS_PER_REWARD } from '@/shared/types';
import type { RewardPreview } from '../pricing';
import { useOnlineCartStore } from '../store';

export interface LoyaltyRewardBoxProps {
  signedIn: boolean;
  currentStamps: number;
  isLoading: boolean;
  isError?: boolean;
  onRetry?: () => void;
  canRedeem: boolean;
  redeemReward: boolean;
  rewardLineKey: string | null;
  rewardPreview: RewardPreview | null;
  lines: readonly DineInCartLine[];
}

/**
 * Thẻ đổi 10 tem tích luỹ lấy 1 ly miễn phí (giảm đúng giá gốc 1 ly, topping vẫn tính riêng).
 * Dùng độc lập hoặc kết hợp với mã khuyến mãi trên cùng một đơn hàng.
 */
export function LoyaltyRewardBox({
  signedIn,
  currentStamps,
  isLoading,
  isError = false,
  onRetry,
  canRedeem,
  redeemReward,
  rewardLineKey,
  rewardPreview,
  lines,
}: LoyaltyRewardBoxProps) {
  const setRedeemReward = useOnlineCartStore((s) => s.setRedeemReward);
  const setRewardLineKey = useOnlineCartStore((s) => s.setRewardLineKey);

  if (!signedIn || isLoading) return null;

  if (isError) {
    return (
      <section aria-labelledby="loyalty-reward-title" className="rounded-lg border border-primary-100 bg-white p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Gift className="size-4 shrink-0 text-primary-700" aria-hidden />
            <p id="loyalty-reward-title" className="text-caption text-error-strong">
              Không tải được thông tin thẻ tích tem.
            </p>
          </div>
          {onRetry && (
            <button type="button" onClick={onRetry} className="shrink-0 text-caption font-medium text-primary-700 underline">
              Thử lại
            </button>
          )}
        </div>
      </section>
    );
  }

  const availableRewards = Math.floor(Math.max(0, currentStamps) / LOYALTY_STAMPS_PER_REWARD);
  const stampsRemaining = Math.max(0, LOYALTY_STAMPS_PER_REWARD - currentStamps);
  const eligibleLines = lines.filter((line) => line.unitPrice > 0);

  if (!canRedeem) {
    return (
      <section
        aria-labelledby="loyalty-reward-title"
        className="rounded-lg border border-primary-100 bg-white p-3.5"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-50 text-primary-700">
            <Gift className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h3 id="loyalty-reward-title" className="text-body font-semibold text-gray-900">
              Thẻ tích tem: {currentStamps}/{LOYALTY_STAMPS_PER_REWARD} ly
            </h3>
            <p className="text-caption text-gray-600">
              {stampsRemaining > 0
                ? `Còn ${stampsRemaining} ly nữa để đổi miễn phí 1 ly đồ uống.`
                : 'Chọn đồ uống có giá lớn hơn 0đ để đổi thưởng.'}
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="loyalty-reward-title"
      className={cn(
        'space-y-3 rounded-lg border p-3.5 transition-colors',
        redeemReward ? 'border-primary-600 bg-primary-50/70' : 'border-primary-200 bg-white',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-primary-100 text-primary-700">
            <Gift className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 id="loyalty-reward-title" className="text-body font-semibold text-gray-900">
              Đổi 10 tem – Miễn phí 1 ly
            </h3>
            <p className="text-caption text-gray-600">
              Bạn đang có <strong className="text-primary-700">{currentStamps} tem</strong> ({availableRewards} lượt đổi).
            </p>
            <p className="mt-0.5 text-caption text-gray-500">
              Miễn phí giá gốc 1 ly (topping vẫn tính riêng). Dùng được cùng mã khuyến mãi.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={redeemReward}
          aria-labelledby="loyalty-reward-title"
          onClick={() => setRedeemReward(!redeemReward)}
          className={cn(
            'relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary-300',
            redeemReward ? 'bg-primary-600' : 'bg-gray-300',
          )}
        >
          <span
            className={cn(
              'absolute top-0.5 size-6 rounded-full bg-white shadow transition-all',
              redeemReward ? 'left-[22px]' : 'left-0.5',
            )}
          />
        </button>
      </div>

      {redeemReward && rewardPreview && (
        <div className="space-y-2 border-t border-primary-100 pt-2.5 text-caption">
          <p className="font-medium text-success-strong">
            Đã chọn đổi thưởng: {rewardPreview.productName}
            {rewardPreview.variantName && rewardPreview.variantName !== 'Standard' ? ` (${rewardPreview.variantName})` : ''}{' '}
            (-{formatVnd(rewardPreview.unitPrice)})
          </p>
          <p className="text-gray-600">
            Số tem còn lại sau khi đặt đơn: <strong>{currentStamps - LOYALTY_STAMPS_PER_REWARD} tem</strong>
          </p>

          {eligibleLines.length > 1 && (
            <label className="block pt-1">
              <span className="mb-1 block font-medium text-gray-700">Áp dụng miễn phí 1 ly cho món</span>
              <select
                aria-label="Chọn món đổi thưởng"
                value={rewardLineKey ?? rewardPreview.lineKey ?? ''}
                onChange={(e) => setRewardLineKey(e.target.value || null)}
                className="h-10 w-full rounded-md border border-primary-200 bg-white px-3 text-body text-gray-900 focus:border-primary-600 focus:outline-none"
              >
                {eligibleLines.map((line) => (
                  <option key={line.key} value={line.key}>
                    {line.productName}
                    {line.variantName && line.variantName !== 'Standard' ? ` (${line.variantName})` : ''} — giảm {formatVnd(line.unitPrice)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </section>
  );
}
