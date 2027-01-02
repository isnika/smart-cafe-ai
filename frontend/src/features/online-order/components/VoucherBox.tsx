import { useEffect, useState, type FormEvent } from 'react';
import { Ticket, X } from 'lucide-react';
import { formatVnd } from '@/shared/lib';
import { cn } from '@/shared/lib/cn';
import type { Voucher } from '@/shared/types';
import { Button } from '@/shared/ui';
import { isVoucherEnabled } from '../config';
import { useOnlineCartStore } from '../store';

export interface VoucherBoxProps {
  appliedCode: string | null;
  message: string | null;
  discountAmount?: number;
  checking?: boolean;
  availableVouchers?: readonly Voucher[];
  orderAmount?: number;
  onRetry?: () => void;
}

function describeVoucherDiscount(voucher: Voucher): string {
  if (voucher.discountType === 'Percent') {
    const cap = voucher.maxDiscountAmount ? ` (tối đa ${formatVnd(voucher.maxDiscountAmount)})` : '';
    return `Giảm ${voucher.discountValue}%${cap}`;
  }
  return `Giảm ${formatVnd(voucher.discountValue)}`;
}

/**
 * Ô nhập và chọn mã khuyến mãi. Chỉ lưu mã; mức giảm do Engagement Service trả qua useOnlinePricing.
 */
export function VoucherBox({
  appliedCode,
  message,
  discountAmount = 0,
  checking = false,
  availableVouchers = [],
  orderAmount,
  onRetry,
}: VoucherBoxProps) {
  const code = useOnlineCartStore((s) => s.voucherCode);
  const setVoucher = useOnlineCartStore((s) => s.setVoucher);
  const [draft, setDraft] = useState(code ?? '');
  const [emptyHint, setEmptyHint] = useState(false);
  const disabled = !isVoucherEnabled();

  useEffect(() => {
    setDraft(code ?? '');
    if (code) setEmptyHint(false);
  }, [code]);

  function apply(e: FormEvent) {
    e.preventDefault();
    if (disabled) return;
    const next = draft.trim().toUpperCase();
    if (!next) {
      setVoucher(null);
      setEmptyHint(true);
      return;
    }
    setEmptyHint(false);
    if (code === next) {
      onRetry?.();
    } else {
      setVoucher(next);
    }
  }

  function clearCode() {
    setDraft('');
    setEmptyHint(false);
    setVoucher(null);
  }

  return (
    <section aria-labelledby="voucher-title" className="space-y-2.5">
      <h2 id="voucher-title" className="text-body-lg font-semibold">
        Mã khuyến mãi
      </h2>
      <form onSubmit={apply} className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Mã khuyến mãi</span>
          <Ticket className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" aria-hidden />
          <input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (emptyHint) setEmptyHint(false);
            }}
            placeholder="Nhập mã giảm giá"
            disabled={disabled}
            autoCapitalize="characters"
            className="h-12 w-full rounded-lg border border-primary-100 bg-white pl-9 pr-9 text-body placeholder:text-gray-500 focus:border-primary-600 focus:outline-none"
          />
          {(draft || code) && !disabled && (
            <button
              type="button"
              onClick={clearCode}
              aria-label="Bỏ mã giảm giá"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </label>
        <Button type="submit" size="lg" className="rounded-lg" disabled={disabled || checking}>
          Áp dụng
        </Button>
      </form>
      {disabled && <p className="text-caption text-gray-500">Mã khuyến mãi sẽ sớm được hỗ trợ.</p>}
      {checking && (
        <p role="status" className="text-caption text-gray-500">
          Đang kiểm tra mã khuyến mãi…
        </p>
      )}
      {!checking && appliedCode && (
        <div className="flex items-center justify-between gap-2 text-caption text-success-strong">
          <p>
            Đã áp dụng mã <strong>{appliedCode}</strong>
            {discountAmount > 0 ? ` (-${formatVnd(discountAmount)})` : ''}
          </p>
          <button type="button" onClick={clearCode} className="shrink-0 font-medium underline hover:text-gray-900">
            Bỏ mã
          </button>
        </div>
      )}
      {!checking && message && (
        <p role="alert" className="text-caption text-error-strong">
          {message}
        </p>
      )}
      {!checking && !message && !appliedCode && emptyHint && (
        <p role="alert" className="text-caption text-error-strong">
          {availableVouchers.length > 0
            ? 'Vui lòng nhập mã khuyến mãi hoặc chọn mã khả dụng bên dưới.'
            : 'Vui lòng nhập mã khuyến mãi trước khi bấm Áp dụng.'}
        </p>
      )}

      {!disabled && availableVouchers.length > 0 && (
        <div className="space-y-2 pt-1">
          <p className="text-caption font-medium text-gray-600">Mã khuyến mãi khả dụng</p>
          <ul className="space-y-2" aria-label="Danh sách mã khuyến mãi khả dụng">
            {availableVouchers.map((voucher) => {
              const normalized = voucher.code.toUpperCase();
              const isApplied = appliedCode?.toUpperCase() === normalized;
              const isSelected = code?.toUpperCase() === normalized;
              const shortfall = orderAmount !== undefined ? Math.max(0, voucher.minOrderAmount - orderAmount) : 0;
              const meetsMinOrder = shortfall === 0 && (orderAmount === undefined || orderAmount > 0);
              return (
                <li
                  key={voucher.id}
                  className={cn(
                    'flex items-center justify-between gap-3 rounded-lg border p-3',
                    isApplied ? 'border-primary-600 bg-primary-50/70' : 'border-primary-100 bg-white',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-primary-100 px-1.5 py-0.5 font-mono text-caption font-semibold text-primary-800">
                        {normalized}
                      </span>
                      <span className="text-caption font-semibold text-gray-900">{describeVoucherDiscount(voucher)}</span>
                    </div>
                    <p className="mt-0.5 truncate text-caption text-gray-700">{voucher.name}</p>
                    {voucher.minOrderAmount > 0 && (
                      <p className="text-caption text-gray-500">
                        Đơn tối thiểu {formatVnd(voucher.minOrderAmount)}
                        {shortfall > 0 ? ` · Thiếu ${formatVnd(shortfall)}` : ''}
                      </p>
                    )}
                    {orderAmount === 0 && (
                      <p className="text-caption text-gray-500">Giá trị món sau giảm thưởng bằng 0đ</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isApplied ? 'outline' : 'primary'}
                    disabled={!isApplied && !meetsMinOrder}
                    onClick={() => (isApplied || isSelected ? clearCode() : setVoucher(normalized))}
                    className="shrink-0 rounded-md"
                  >
                    {isApplied ? 'Đang dùng' : 'Dùng mã'}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
