import type {
  CashMovement,
  CashMovementInput,
  CashierShift,
  CloseCashierShiftInput,
  CreateRefundInput,
  DeliveryInfoSnapshot,
  InvoiceDetail,
  InvoiceItem,
  InvoiceOrderRef,
  InvoiceRelationType,
  InvoiceRequestInput,
  InvoiceStatus,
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
import { ApiError, http, isApiError } from './http';
import { useAuthStore } from '@/features/auth/store';

export const DEFAULT_RETAIL_BUYER_NAME = 'Khách lẻ';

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

const fulfillment = (v: unknown): DeliveryInfoSnapshot['fulfillmentType'] =>
  v === 'Delivery' || v === 'Pickup' || v === 'Dine_In' ? v : null;

export function toDeliveryInfoSnapshot(raw: unknown): DeliveryInfoSnapshot {
  const r: Loose = isRecord(raw) ? raw : {};
  return {
    orderId: num(r.orderId ?? r.order_id ?? r.id),
    orderCode: str(r.orderCode ?? r.order_code),
    fulfillmentType: fulfillment(r.fulfillmentType ?? r.fulfillment_type),
    deliveryName: str(r.deliveryName ?? r.delivery_name),
    deliveryPhone: str(r.deliveryPhone ?? r.delivery_phone),
    deliveryAddress: str(r.deliveryAddress ?? r.delivery_address),
    deliveryNote: str(r.deliveryNote ?? r.delivery_note ?? r.note),
  };
}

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
 * Header Idempotency-Key BẮT BUỘC. Không gửi số tiền tổng/giá: chỉ allocations do caller cung cấp.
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
  orderId?: number;
  status?: PaymentGatewayStatus;
  signal?: AbortSignal;
}

/** GET /payments lọc danh sách; data có thể là mảng hoặc envelope summary + allocations. */
export async function listPayments(input: ListPaymentsInput = {}): Promise<PayResult[]> {
  const raw = await http.get<unknown>('/payments', {
    query: { order_id: input.orderId, status: input.status },
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const rows = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.items) ? raw.items : [];
  return rows.map((row) => toPayResult(row));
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
 * Mapper hóa đơn điện tử từ response BE (`InvoiceResponse`) sang `InvoiceDetail` trên FE.
 * Chuyển đổi an toàn DECIMAL dạng chuỗi → number, đồng bộ cả thông tin đối chiếu thanh toán và đơn hàng.
 */
export function toInvoiceDetail(raw: unknown): InvoiceDetail {
  const r: Loose = isRecord(raw) ? raw : {};
  const id = numOr0(r.id);
  const totalAmount = numOr0(r.totalAmount);
  const vatRate = num(r.vatRate) ?? 8;
  const vatAmount = num(r.vatAmount) ?? Math.round(totalAmount - totalAmount / (1 + vatRate / 100));
  const subtotalAmount = num(r.subtotalAmount) ?? Math.max(0, totalAmount - vatAmount);

  const rawOrders = Array.isArray(r.orders) ? r.orders : [];
  let orders: InvoiceOrderRef[] = rawOrders
    .filter(isRecord)
    .map((o) => {
      const oId = numOr0(o.id ?? o.orderId ?? o.order_id);
      return { id: oId, orderCode: str(o.orderCode ?? o.order_code) ?? String(oId) };
    });
  if (orders.length === 0) {
    const singleOrderId = num(r.orderId ?? r.order_id);
    if (singleOrderId !== null) {
      orders = [{ id: singleOrderId, orderCode: str(r.orderCode ?? r.order_code) ?? String(singleOrderId) }];
    }
  }

  const rawDeliveryInfos = r.deliveryInfos ?? r.delivery_infos;
  const deliveryInfos = Array.isArray(rawDeliveryInfos)
    ? rawDeliveryInfos.filter(isRecord).map(toDeliveryInfoSnapshot)
    : [];

  const rawItems = Array.isArray(r.items) ? r.items : [];
  const items: InvoiceItem[] = rawItems.filter(isRecord).map((it, idx) => {
    const lineNo = num(it.lineNo) ?? idx + 1;
    const quantity = num(it.quantity) ?? 1;
    const unitPrice = numOr0(it.unitPrice);
    const amount = num(it.amount) ?? unitPrice * quantity;
    return {
      id: num(it.id) ?? lineNo,
      invoiceId: num(it.invoiceId) ?? id,
      lineNo,
      description: str(it.description) ?? 'Đồ uống',
      unit: str(it.unit),
      quantity,
      unitPrice,
      amount,
      vatRate: num(it.vatRate) ?? vatRate,
    };
  });

  const grossFallback = items.length > 0 ? items.reduce((s, it) => s + it.amount, 0) : totalAmount;

  return {
    id,
    invoiceNumber: str(r.invoiceNumber),
    symbol: str(r.symbol) ?? '1C26TAA',
    templateCode: str(r.templateCode) ?? '1/001',
    buyerName: str(r.buyerName) ?? DEFAULT_RETAIL_BUYER_NAME,
    buyerTaxCode: str(r.buyerTaxCode),
    buyerAddress: str(r.buyerAddress),
    email: str(r.email),
    subtotalAmount,
    vatRate,
    vatAmount,
    totalAmount,
    lookupCode: str(r.lookupCode),
    pdfUrl: str(r.pdfUrl),
    status: (str(r.status) as InvoiceStatus | null) ?? 'Requested',
    relatedInvoiceId: num(r.relatedInvoiceId),
    relationType: (str(r.relationType) as InvoiceRelationType | null) ?? null,
    issuedAt: str(r.issuedAt),
    createdAt: str(r.createdAt) ?? '',
    paymentId: numOr0(r.paymentId),
    paymentMethod: ((str(r.paymentMethod) ?? 'Cash') as PaymentMethod),
    paymentStatus: ((str(r.paymentStatus) ?? 'Success') as PaymentGatewayStatus),
    paidAt: str(r.paidAt) ?? str(r.issuedAt) ?? str(r.createdAt) ?? '',
    orders,
    deliveryInfos,
    items,
    grossAmount: num(r.grossAmount) ?? grossFallback,
    discountAmount: numOr0(r.discountAmount),
    deliveryFee: numOr0(r.deliveryFee),
  };
}

/**
 * Tra cứu hóa đơn điện tử của đơn hàng qua `GET /invoices?order_id={orderId}`.
 * Chỉ đọc: không bao giờ tự tạo hóa đơn hay giao dịch mới.
 * 400 VALIDATION_ERROR, 404 ORDER_NOT_FOUND | INVOICE_NOT_FOUND, 409 PAYMENT_NOT_COMPLETED.
 */
export async function getInvoiceByOrder(orderId: number, signal?: AbortSignal): Promise<InvoiceDetail> {
  const raw = await http.get<unknown>('/invoices', {
    query: { order_id: orderId },
    ...(signal ? { signal } : {}),
  });
  const rows = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.items) ? raw.items : isRecord(raw) ? [raw] : [];
  if (rows.length === 0) {
    throw new ApiError(404, { code: 'INVOICE_NOT_FOUND', message: `Đơn hàng #${orderId} chưa có hóa đơn điện tử` });
  }
  return toInvoiceDetail(rows[0]);
}

export const getInvoiceById = async (id: number, signal?: AbortSignal): Promise<InvoiceDetail> =>
  toInvoiceDetail(await http.get<unknown>(`/invoices/${id}`, signal ? { signal } : {}));

export interface ListInvoicesInput {
  status?: InvoiceStatus;
  orderId?: number;
  page?: number;
  size?: number;
  signal?: AbortSignal;
}

export async function listInvoices(input: ListInvoicesInput = {}): Promise<InvoiceDetail[]> {
  const raw = await http.get<unknown>('/invoices', {
    query: { status: input.status, order_id: input.orderId, page: input.page, size: input.size },
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const rows = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.items) ? raw.items : [];
  return rows.map((row) => toInvoiceDetail(row));
}

export async function listMyInvoices(page = 1, size = 20, signal?: AbortSignal): Promise<InvoiceDetail[]> {
  const raw = await http.get<unknown>('/invoices/me', { query: { page, size }, ...(signal ? { signal } : {}) });
  const rows = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.items) ? raw.items : [];
  return rows.map((row) => toInvoiceDetail(row));
}

/** Tạo yêu cầu hóa đơn (`POST /invoices` -> `Requested`). Mặc định "Khách lẻ" nếu không truyền `buyerName`. */
export async function requestInvoice(
  input: Partial<InvoiceRequestInput> & { orderId: number },
  signal?: AbortSignal,
): Promise<InvoiceDetail> {
  const buyerName = input.buyerName !== undefined ? input.buyerName.trim() || DEFAULT_RETAIL_BUYER_NAME : DEFAULT_RETAIL_BUYER_NAME;
  const buyerTaxCode = input.buyerTaxCode?.trim() || undefined;
  const buyerAddress = input.buyerAddress?.trim() || undefined;
  const email = input.email?.trim() || undefined;
  const raw = await http.post<unknown>(
    '/invoices',
    {
      orderId: input.orderId,
      buyerName,
      ...(buyerTaxCode ? { buyerTaxCode } : {}),
      ...(buyerAddress ? { buyerAddress } : {}),
      ...(email ? { email } : {}),
    },
    { snake: true, ...(signal ? { signal } : {}) },
  );
  return toInvoiceDetail(raw);
}

/** Phát hành hóa đơn điện tử (`POST /invoices/{id}/issue` -> `Issued`). Idempotent khi đã `Issued`. */
export async function issueInvoice(id: number, signal?: AbortSignal): Promise<InvoiceDetail> {
  return toInvoiceDetail(await http.post<unknown>(`/invoices/${id}/issue`, undefined, signal ? { signal } : {}));
}

/**
 * Tạo rồi phát hành hóa đơn cho đơn đã thanh toán thành công (chống tạo trùng):
 *  - Gọi `POST /invoices` (mặc định "Khách lẻ" nếu không nhập thông tin người mua).
 *  - Nếu đơn đã có hóa đơn active (`409 INVOICE_ALREADY_EXISTS`), tra lại qua `GET /invoices?order_id=...`.
 *  - Nếu hóa đơn đang ở trạng thái `Requested`, gọi `POST /invoices/{id}/issue` để phát hành.
 */
export async function ensureIssuedInvoice(
  orderId: number,
  buyer?: Partial<InvoiceRequestInput>,
  signal?: AbortSignal,
): Promise<InvoiceDetail> {
  let invoice: InvoiceDetail;
  try {
    invoice = await requestInvoice({ orderId, ...buyer }, signal);
  } catch (e) {
    if (isApiError(e) && (e.status === 409 || e.code === 'INVOICE_ALREADY_EXISTS')) {
      invoice = await getInvoiceByOrder(orderId, signal);
    } else {
      throw e;
    }
  }
  if (invoice.status === 'Issued') return invoice;
  return issueInvoice(invoice.id, signal);
}

export const downloadInvoice = async (id: number, signal?: AbortSignal): Promise<Blob> => {
  const token = useAuthStore.getState().accessToken;
  const runtimeBase = typeof window !== 'undefined' ? window.__SMART_CAFE_CONFIG__?.apiBaseUrl : undefined;
  const baseUrl = (runtimeBase ?? import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/invoices/${id}/pdf`, {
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
