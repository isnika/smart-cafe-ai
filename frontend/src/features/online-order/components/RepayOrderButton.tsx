import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { toast } from 'sonner';
import { describeOnlineError } from '@/features/online-order/errors';
import { browserRedirect, initiatePayment, newKey } from '@/features/online-order/payment';
import type { MyOrderSummary } from '@/shared/api/order-me.types';
import { parseUtc } from '@/shared/lib';
import { Button } from '@/shared/ui';

type RepayableOrder = Pick<
  MyOrderSummary,
  'id' | 'orderCode' | 'branchId' | 'orderSource' | 'status' | 'paymentStatus' | 'finalAmount'
> & { expiresAt?: string | null };

function canRepayOrder(order: RepayableOrder, now: Date = new Date()): boolean {
  if (order.orderSource !== 'Online' || order.status !== 'Pending_Payment' || order.paymentStatus !== 'Unpaid') return false;
  const deadline = parseUtc(order.expiresAt);
  return !deadline || deadline.getTime() > now.getTime();
}

interface Props {
  order: RepayableOrder;
  now?: Date;
  fullWidth?: boolean;
}

export function RepayOrderButton({ order, now, fullWidth }: Props) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);

  if (!canRepayOrder(order, now)) return null;

  const repay = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const next = await initiatePayment(
        { id: order.id, branchId: order.branchId, finalAmount: order.finalAmount },
        'card',
        { idempotencyKey: newKey() },
      );
      if (next.kind === 'external') browserRedirect.assign(next.url);
      else if (next.kind === 'gateway') navigate(next.path);
    } catch (error) {
      toast.error(describeOnlineError(error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      size="sm"
      loading={loading}
      fullWidth={fullWidth}
      aria-label={`Thanh toán lại đơn #${order.orderCode}`}
      onClick={() => void repay()}
      className="relative z-10"
    >
      Thanh toán lại
    </Button>
  );
}
