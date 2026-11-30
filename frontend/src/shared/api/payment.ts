import type {
  CashMovement,
  CashMovementInput,
  CashierShift,
  CloseCashierShiftInput,
  CreateRefundInput,
  InvoiceDetail,
  InvoiceRequestInput,
  OpenCashierShiftInput,
  Invoice,
  Payment,
  PaymentGatewayStatus,
  PaymentMethod,
  PaymentOrderAllocation,
  PayOrdersInput,
  PayResult,
  Refund,
  SimulatePaymentInput,
} from '@/shared/types';
import { HEADER_IDEMPOTENCY_KEY } from './guest';
import { ApiError, http } from './http';
import { useAuthStore } from '@/features/auth/store';

const P = '/payment';

/** Khách guest quét QR bàn chứng minh quyền với đơn Dine-in của mình bằng sessionCode của phiên bàn. */
export interface PaymentCallOptions {
  sessionCode?: string | null;
  signal?: AbortSignal;
}

const callOptions = (o?: PaymentCallOptions) => ({
  ...(o?.sessionCode ? { headers: { 'X-Table-Session-Code': o.sessionCode } } : {}),
  ...(o?.signal ? { signal: o.signal } : {}),
});

/** 1..N đơn; VNPay/Momo trả `redirectUrl`. */
export const payOrders = (input: PayOrdersInput, opts?: PaymentCallOptions) =>
  http.post<PayResult>(`${P}/payments`, input, callOptions(opts));

/** Trạng thái một giao dịch (polling của trang cổng thanh toán). */
export const getPayment = (id: number, opts?: PaymentCallOptions) => http.get<PayResult>(`${P}/payments/${id}`, callOptions(opts));

// ── Spec v1: POST /payments, GET /payments/{id} (Bearer, envelope chuẩn) ──────────────
// Tách khỏi `payOrders`/`getPayment` ở trên (đường dẫn mock `/payment/payments`, dùng cho Dine-in).

export interface CreatePaymentAllocationInput {
  orderId: number;
  /** Số tiền do CALLER truyền (lấy từ đơn/server); client này không tự tính. */
  allocatedAmount: number;
}

/** Body spec: {branch_id, payment_method, allocations:[{order_id, allocated_amount}], return_url} (snake_case do `snake: true`). */
export interface CreatePaymentInput {
  branchId: number;
  paymentMethod: PaymentMethod;
  allocations: CreatePaymentAllocationInput[];
  returnUrl?: string;
  cashierShiftId?: number;
  tableSessionId?: number;
}

export interface CreatePaymentCtx {
  /** BẮT BUỘC: caller giữ nguyên key khi retry cùng một lần thanh toán, sinh key mới cho lần mới. */
  idempotencyKey: string;
  signal?: AbortSignal;
}

type Loose = Record<string, unknown>;

const isRecord = (v: unknown): v is Loose => v !== null && typeof v === 'object' && !Array.isArray(v);

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const numOr0 = (v: unknown): number => num(v) ?? 0;
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function toPaymentAllocation(raw: unknown, fallbackPaymentId: number): PaymentOrderAllocation {
  const a: Loose = isRecord(raw) ? raw : {};
  return {
    id: numOr0(a.id),
    paymentId: num(a.paymentId) ?? fallbackPaymentId,
    orderId: numOr0(a.orderId),
    allocatedAmount: numOr0(a.allocatedAmount ?? a.amount),
    createdAt: str(a.createdAt) ?? '',
  };
}

function toPayment(raw: Loose): Payment {
  return {
    id: numOr0(raw.id ?? raw.paymentId),
    branchId: numOr0(raw.branchId),
    cashierShiftId: num(raw.cashierShiftId),
    idempotencyKey: str(raw.idempotencyKey),
    paymentMethod: (raw.paymentMethod ?? raw.method) as PaymentMethod,
    amount: numOr0(raw.amount ?? raw.totalAmount),
    refundedAmount: numOr0(raw.refundedAmount),
    cashReceived: num(raw.cashReceived),
    changeAmount: num(raw.changeAmount),
    collectedBy: str(raw.collectedBy),
    transactionId: str(raw.transactionId),
    status: raw.status as PaymentGatewayStatus,
    expiresAt: str(raw.expiresAt),
    paidAt: str(raw.paidAt),
    createdBy: str(raw.createdBy),
    createdAt: str(raw.createdAt) ?? '',
    updatedAt: str(raw.updatedAt) ?? str(raw.createdAt) ?? '',
  };
}

/**
 * Mapper (data đã camelCase bởi http.ts): nhận cả hai dạng response
 *  - lồng:   { payment: {...}, allocations: [...], redirectUrl | paymentUrl }
 *  - phẳng:  { id, status, ..., allocations: [...], paymentUrl }  (payment_url → paymentUrl)
 * DECIMAL dạng chuỗi → number; thiếu mảng → []; `paymentUrl` được đưa về `redirectUrl` của `PayResult`.
 */
export function toPayResult(raw: unknown): PayResult {
  const r: Loose = isRecord(raw) ? raw : {};
  const payment = toPayment(isRecord(r.payment) ? r.payment : r);
  let rawAllocations = Array.isArray(r.allocations) ? r.allocations : [];
  if (rawAllocations.length === 0) {
    const singleOrderId = num(r.orderId ?? (isRecord(r.payment) ? (r.payment as Loose).orderId : null));
    if (singleOrderId !== null) {
      rawAllocations = [{ id: 0, paymentId: payment.id, orderId: singleOrderId, allocatedAmount: payment.amount }];
    } else if (Array.isArray(r.allocatedOrderIds)) {
      rawAllocations = r.allocatedOrderIds.map((oId) => ({ id: 0, paymentId: payment.id, orderId: numOr0(oId), allocatedAmount: payment.amount }));
    }
  }
  const inner: Loose = isRecord(r.payment) ? r.payment : {};
  return {
    payment,
    allocations: rawAllocations.map((a) => toPaymentAllocation(a, payment.id)),
    redirectUrl: str(r.redirectUrl) ?? str(r.paymentUrl) ?? str(inner.redirectUrl) ?? str(inner.paymentUrl),
    invoice: isRecord(r.invoice) ? (r.invoice as unknown as Invoice) : null,
  };
}

/**
 * POST /payments. Bearer mặc định của http.ts (401 → refresh single-flight), envelope chuẩn.
 * Idempotency key is sent in both the body (backend contract) and header (gateway compatibility).
 * Không gửi số tiền tổng/giá: chỉ allocations do caller cung cấp.
 * Lỗi (409 IDEMPOTENCY_KEY_REUSED, ORDER_ALREADY_PAID, ...) được ném dưới dạng `ApiError`.
 */
export const createPayment = async (input: CreatePaymentInput, ctx: CreatePaymentCtx): Promise<PayResult> => {
  const firstOrderId = input.allocations?.[0]?.orderId;
  return toPayResult(
    await http.post<unknown>(
      '/payments',
      {
        ...(firstOrderId !== undefined ? { orderId: firstOrderId, order_id: firstOrderId } : {}),
        branchId: input.branchId,
        paymentMethod: input.paymentMethod,
        allocations: input.allocations.map((a) => ({ orderId: a.orderId, allocatedAmount: a.allocatedAmount })),
        idempotencyKey: ctx.idempotencyKey,
        ...(input.returnUrl ? { returnUrl: input.returnUrl } : {}),
        ...(input.cashierShiftId !== undefined ? { cashierShiftId: input.cashierShiftId } : {}),
        ...(input.tableSessionId !== undefined ? { tableSessionId: input.tableSessionId } : {}),
      },
      {
        snake: true,
        headers: { [HEADER_IDEMPOTENCY_KEY]: ctx.idempotencyKey },
        ...(ctx.signal ? { signal: ctx.signal } : {}),
      },
    ),
  );
};

/** Gắn shift hiện hành và giữ nguyên Idempotency-Key qua mọi lần retry giao dịch cashier. */
export async function confirmCashPayment(id: number, input: { cashierShiftId?: number; cashReceived?: number }, signal?: AbortSignal): Promise<PayResult> {
  return toPayResult(await http.post<unknown>(`/payments/${id}/confirm-cash`, input, {
    snake: true,
    ...(signal ? { signal } : {}),
  }));
}

export interface ListPaymentsInput {
  branchId?: number;
  orderId?: number;
  status?: PaymentGatewayStatus;
  page?: number;
  size?: number;
  signal?: AbortSignal;
}

/** GET /payments supports branch_id/page/size; order and status filters are applied to the returned page. */
export async function listPayments(input: ListPaymentsInput = {}): Promise<PayResult[]> {
  const firstPage = input.page ?? 1;
  const size = input.size ?? 100;
  let page = firstPage;
  let hasMore = true;
  const results: PayResult[] = [];

  while (hasMore) {
    const response = await http.getWithMeta<unknown>('/payments', {
      query: { branch_id: input.branchId, page, size },
      ...(input.signal ? { signal: input.signal } : {}),
    });
    const data = response.data;
    const rows = Array.isArray(data)
      ? data
      : isRecord(data) && Array.isArray(data.items)
        ? data.items
        : isRecord(data) && Array.isArray(data.content)
          ? data.content
          : null;
    if (!rows) throw new ApiError(502, { code: 'INVALID_RESPONSE', message: 'Phản hồi danh sách thanh toán không hợp lệ' });

    results.push(...rows
      .map((row) => toPayResult(row))
      .filter((result) =>
        (input.status === undefined || result.payment.status === input.status) &&
        (input.orderId === undefined || result.allocations.some((allocation) => allocation.orderId === input.orderId)),
      ));

      if (input.orderId === undefined || typeof response.meta?.totalPages !== 'number') break;
      hasMore = page < response.meta.totalPages;
    page += 1;
  }

  return results;
}

/** GET /payments/{id}: trạng thái giao dịch (dùng cho polling sau khi quay về từ cổng). */
export const getPaymentById = async (id: number, opts?: { signal?: AbortSignal }): Promise<PayResult> =>
  toPayResult(await http.get<unknown>(`/payments/${id}`, opts?.signal ? { signal: opts.signal } : {}));

/** Gửi callback params từ cổng VNPay về backend xử lý cập nhật trạng thái giao dịch. */
export const confirmVnPayReturn = async (params: Record<string, string>, signal?: AbortSignal): Promise<PayResult> =>
  toPayResult(await http.get<unknown>('/payments/vnpay/return', { query: params, ...(signal ? { signal } : {}) }));

/** Gửi callback params từ cổng MoMo về backend xử lý cập nhật trạng thái giao dịch. */
export const confirmMomoReturn = async (params: Record<string, string>, signal?: AbortSignal): Promise<PayResult> =>
  toPayResult(await http.get<unknown>('/payments/momo/return', { query: params, ...(signal ? { signal } : {}) }));

/** MOCK: đóng vai IPN của cổng thanh toán. Backend thật không có endpoint này. */
export const simulatePayment = (id: number, input: SimulatePaymentInput, opts?: PaymentCallOptions) =>
  http.post<PayResult>(`${P}/payments/${id}/simulate`, input, callOptions(opts));

/**
 * Hóa đơn điện tử của giao dịch thanh toán thành công của đơn. Chỉ đọc: không bao giờ tạo hóa đơn mới
 * (hóa đơn được phát hành đúng 1 lần cùng giao dịch). 404 ORDER_NOT_FOUND | INVOICE_NOT_FOUND,
 * 409 PAYMENT_NOT_COMPLETED khi đơn chưa có giao dịch thành công.
 */
export const getInvoiceByOrder = (orderId: number, signal?: AbortSignal) =>
  http.get<InvoiceDetail>(`${P}/invoices`, { query: { orderId }, signal });

export const listMyInvoices = (page = 1, size = 20, signal?: AbortSignal) =>
  http.get<InvoiceDetail[]>('/invoices/me', { query: { page, size }, signal });
export const requestInvoice = (input: InvoiceRequestInput & { orderId: number }) =>
  http.post<InvoiceDetail>('/invoices', input, { snake: true });
export const downloadInvoice = async (id: number, signal?: AbortSignal): Promise<Blob> => {
  const token = useAuthStore.getState().accessToken;
  const response = await fetch(`${(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')}/invoices/${id}/pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal,
  });
  if (!response.ok) throw new Error(`Không thể tải hóa đơn (${response.status})`);
  return response.blob();
};

// Cashier shift
export const getCurrentCashierShift = (branchId: number, registerCode?: string) =>
  http.get<CashierShift | null>(`${P}/cashier-shifts/current`, { query: { branchId, registerCode } });
export const openCashierShift = (input: OpenCashierShiftInput) => http.post<CashierShift>(`${P}/cashier-shifts`, input);
export const closeCashierShift = (id: number, input: CloseCashierShiftInput) =>
  http.post<CashierShift>(`${P}/cashier-shifts/${id}/close`, input);
export const listCashMovements = (shiftId: number) => http.get<CashMovement[]>(`${P}/cashier-shifts/${shiftId}/movements`);
export const addCashMovement = (shiftId: number, input: CashMovementInput) =>
  http.post<CashMovement>(`${P}/cashier-shifts/${shiftId}/movements`, input);

// Refund
export const createRefund = (input: CreateRefundInput) => http.post<Refund>(`${P}/refunds`, input);
