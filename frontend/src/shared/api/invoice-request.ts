import { useAuthStore } from '@/features/auth/store';
import type { DeliveryInfoSnapshot, InvoiceDetail, PaymentGatewayStatus, PaymentMethod } from '@/shared/types';
import { HEADER_SESSION_CODE } from './guest';
import { ApiError, http } from './http';
import { toDeliveryInfoSnapshot, toInvoiceDetail } from './payment';

const getAccessToken = () => useAuthStore.getState().accessToken;

export const HEADER_INVOICE_ACCESS_TOKEN = 'X-Invoice-Access-Token';

export type InvoiceRequestStatus =
  | 'PENDING'
  | 'NEED_INFORMATION'
  | 'PROCESSING'
  | 'ISSUED'
  | 'FAILED'
  | 'REJECTED'
  | 'CANCELLED';

export type InvoiceEmailStatus = 'NOT_SENT' | 'PENDING' | 'SENT' | 'FAILED';

export type InvoiceType = 'ORIGINAL' | 'REPLACEMENT' | 'ADJUSTMENT';

export type MockProviderMode =
  | 'SUCCESS'
  | 'FAIL'
  | 'TIMEOUT_WITHOUT_ISSUE'
  | 'TIMEOUT_ALREADY_ISSUED';

export interface InvoiceLineSnapshot {
  lineNo: number;
  orderId: number | null;
  orderCode: string | null;
  productId: number | null;
  description: string;
  unit: string | null;
  quantity: number;
  unitPrice: number;
  subtotalAmount: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
}

export interface InvoiceStatusHistoryItem {
  id: number;
  invoiceRequestId: number;
  previousStatus: InvoiceRequestStatus | null;
  newStatus: InvoiceRequestStatus;
  action: string | null;
  changedBy: string;
  changedByRole: string | null;
  reason: string | null;
  createdAt: string;
}

export interface InvoiceRequestDetail {
  id: number;
  requestCode: string;
  paymentId: number;
  paymentTransactionId: string | null;
  paymentMethod: PaymentMethod | null;
  paymentStatus: PaymentGatewayStatus | null;
  paidAt: string | null;
  branchId: number;
  branchName: string;
  tableSessionId: number | null;
  orderIds: number[];
  orderCodes: string[];
  deliveryInfos?: DeliveryInfoSnapshot[];
  customerId: string | null;
  companyName: string;
  taxCode: string;
  companyAddress: string;
  buyerName: string | null;
  email: string;
  phone: string | null;
  note: string | null;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  items: InvoiceLineSnapshot[];
  status: InvoiceRequestStatus;
  rejectionReason: string | null;
  informationRequiredReason: string | null;
  failureReason: string | null;
  emailStatus: InvoiceEmailStatus;
  emailSentAt: string | null;
  emailLastError: string | null;
  requestedAt: string;
  acceptedBy: string | null;
  processedBy: string | null;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string | null;
  version: number;
  guestAccessToken?: string | null;
  invoice: InvoiceDetail | null;
  histories: InvoiceStatusHistoryItem[];
}

export interface InvoiceRequestPreview {
  paymentId: number;
  paymentTransactionId: string | null;
  paymentMethod: PaymentMethod | null;
  paymentStatus: PaymentGatewayStatus | null;
  paidAt: string | null;
  branchId: number;
  branchName: string;
  sellerName: string;
  sellerTaxCode: string;
  sellerAddress: string;
  tableSessionId: number | null;
  orderIds: number[];
  orderCodes: string[];
  deliveryInfos?: DeliveryInfoSnapshot[];
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  items: InvoiceLineSnapshot[];
  canSubmitRequest: boolean;
  eligibilityMessage: string | null;
  activeRequest: InvoiceRequestDetail | null;
  existingInvoice: InvoiceDetail | null;
}

export interface SubmitInvoiceRequestInput {
  paymentId?: number;
  orderId?: number;
  companyName: string;
  taxCode: string;
  companyAddress: string;
  buyerName?: string | null;
  email: string;
  phone?: string | null;
  note?: string | null;
  issueImmediately?: boolean;
}

export interface SupplementInvoiceRequestInput {
  companyName: string;
  taxCode: string;
  companyAddress: string;
  buyerName?: string | null;
  email: string;
  phone?: string | null;
  note?: string | null;
  version?: number;
}

export interface DailyInvoiceStat {
  date: string;
  requestCount: number;
  issuedCount: number;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export interface BranchInvoiceStat {
  branchId: number;
  branchName: string;
  pendingCount: number;
  failedCount: number;
  issuedCount: number;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export interface InvoiceStatistics {
  branchId: number | null;
  totalRequests: number;
  pendingCount: number;
  needInfoCount: number;
  processingCount: number;
  issuedRequestCount: number;
  failedCount: number;
  rejectedCount: number;
  cancelledCount: number;
  totalIssuedInvoices: number;
  totalSubtotalAmount: number;
  totalTaxAmount: number;
  totalInvoiceAmount: number;
  requestsByStatus: Record<string, number>;
  dailyStats: DailyInvoiceStat[];
  branchStats: BranchInvoiceStat[];
}

export interface InvoiceProviderConfigItem {
  id: number;
  providerCode: string;
  providerName: string;
  branchId: number | null;
  enabled: boolean;
  isActiveDefault: boolean;
  credentialsConfigured: boolean;
  apiBaseUrl: string | null;
  sellerName: string;
  sellerTaxCode: string;
  sellerAddress: string;
  sellerPhone: string | null;
  sellerEmail: string | null;
  invoiceSymbol: string;
  templateCode: string;
  defaultFoodVatRate: number;
  defaultServiceVatRate: number;
  mockMode: MockProviderMode;
  timeoutMs: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface GuestInvoiceAuthCtx {
  sessionCode?: string | null;
  paymentId?: number | null;
  orderId?: number | null;
  signal?: AbortSignal;
}

export interface PaginatedList<T> {
  items: T[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

type Loose = Record<string, unknown>;
const isRecord = (v: unknown): v is Loose => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const numOr0 = (v: unknown): number => num(v) ?? 0;
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

// ── Lưu trữ token xác thực yêu cầu hóa đơn cho khách QR không có tài khoản ──

const tokenPaymentKey = (paymentId: number) => `smartcafe.invoiceAccessToken.payment.${paymentId}`;
const tokenOrderKey = (orderId: number) => `smartcafe.invoiceAccessToken.order.${orderId}`;

export function saveGuestInvoiceToken(token: string, paymentId?: number | null, orderIds?: number[]): void {
  try {
    if (paymentId) localStorage.setItem(tokenPaymentKey(paymentId), token);
    if (orderIds) {
      for (const oid of orderIds) {
        localStorage.setItem(tokenOrderKey(oid), token);
      }
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadGuestInvoiceToken(paymentId?: number | null, orderId?: number | null): string | null {
  try {
    if (paymentId) {
      const byPay = localStorage.getItem(tokenPaymentKey(paymentId));
      if (byPay) return byPay;
    }
    if (orderId) {
      const byOrd = localStorage.getItem(tokenOrderKey(orderId));
      if (byOrd) return byOrd;
    }
  } catch {
    // ignore
  }
  return null;
}

function buildInvoiceHeaders(ctx?: GuestInvoiceAuthCtx): Record<string, string> {
  const headers: Record<string, string> = {};
  if (ctx?.sessionCode) {
    headers[HEADER_SESSION_CODE] = ctx.sessionCode;
  }
  const guestToken = loadGuestInvoiceToken(ctx?.paymentId, ctx?.orderId);
  if (guestToken) {
    headers[HEADER_INVOICE_ACCESS_TOKEN] = guestToken;
  }
  return headers;
}

// ── Mappers ──────────────────────────────────────────────────────────────

function toLineSnapshot(raw: unknown, idx: number): InvoiceLineSnapshot {
  const r: Loose = isRecord(raw) ? raw : {};
  return {
    lineNo: num(r.lineNo) ?? idx + 1,
    orderId: num(r.orderId),
    orderCode: str(r.orderCode),
    productId: num(r.productId),
    description: str(r.description) ?? 'Sản phẩm',
    unit: str(r.unit) ?? 'Món',
    quantity: num(r.quantity) ?? 1,
    unitPrice: numOr0(r.unitPrice),
    subtotalAmount: numOr0(r.subtotalAmount),
    vatRate: num(r.vatRate) ?? 8,
    vatAmount: numOr0(r.vatAmount),
    totalAmount: numOr0(r.totalAmount),
  };
}

function toHistoryItem(raw: unknown): InvoiceStatusHistoryItem {
  const r: Loose = isRecord(raw) ? raw : {};
  return {
    id: numOr0(r.id),
    invoiceRequestId: numOr0(r.invoiceRequestId),
    previousStatus: (str(r.previousStatus) as InvoiceRequestStatus | null) ?? null,
    newStatus: ((str(r.newStatus) ?? 'PENDING') as InvoiceRequestStatus),
    action: str(r.action),
    changedBy: str(r.changedBy) ?? 'SYSTEM',
    changedByRole: str(r.changedByRole),
    reason: str(r.reason),
    createdAt: str(r.createdAt) ?? '',
  };
}

export function toInvoiceRequestDetail(raw: unknown): InvoiceRequestDetail {
  const r: Loose = isRecord(raw) ? raw : {};
  const items = Array.isArray(r.items) ? r.items.map(toLineSnapshot) : [];
  const histories = Array.isArray(r.histories) ? r.histories.map(toHistoryItem) : [];
  const orderIds = Array.isArray(r.orderIds) ? r.orderIds.map((x) => numOr0(x)).filter((x) => x > 0) : [];
  const orderCodes = Array.isArray(r.orderCodes) ? r.orderCodes.map((x) => String(x)) : [];
  const rawDeliveryInfos = r.deliveryInfos ?? r.delivery_infos;
  const deliveryInfos = Array.isArray(rawDeliveryInfos)
    ? rawDeliveryInfos.filter(isRecord).map(toDeliveryInfoSnapshot)
    : [];
  const guestAccessToken = str(r.guestAccessToken);
  const paymentId = numOr0(r.paymentId);

  if (guestAccessToken) {
    saveGuestInvoiceToken(guestAccessToken, paymentId, orderIds);
  }

  return {
    id: numOr0(r.id),
    requestCode: str(r.requestCode) ?? '',
    paymentId,
    paymentTransactionId: str(r.paymentTransactionId),
    paymentMethod: (str(r.paymentMethod) as PaymentMethod | null) ?? null,
    paymentStatus: (str(r.paymentStatus) as PaymentGatewayStatus | null) ?? null,
    paidAt: str(r.paidAt),
    branchId: num(r.branchId) ?? 1,
    branchName: str(r.branchName) ?? 'Chi nhánh',
    tableSessionId: num(r.tableSessionId),
    orderIds,
    orderCodes,
    deliveryInfos,
    customerId: str(r.customerId),
    companyName: str(r.companyName) ?? '',
    taxCode: str(r.taxCode) ?? '',
    companyAddress: str(r.companyAddress) ?? '',
    buyerName: str(r.buyerName),
    email: str(r.email) ?? '',
    phone: str(r.phone),
    note: str(r.note),
    subtotalAmount: numOr0(r.subtotalAmount),
    taxAmount: numOr0(r.taxAmount),
    totalAmount: numOr0(r.totalAmount),
    items,
    status: ((str(r.status) ?? 'PENDING') as InvoiceRequestStatus),
    rejectionReason: str(r.rejectionReason),
    informationRequiredReason: str(r.informationRequiredReason),
    failureReason: str(r.failureReason),
    emailStatus: ((str(r.emailStatus) ?? 'NOT_SENT') as InvoiceEmailStatus),
    emailSentAt: str(r.emailSentAt),
    emailLastError: str(r.emailLastError),
    requestedAt: str(r.requestedAt) ?? str(r.createdAt) ?? '',
    acceptedBy: str(r.acceptedBy),
    processedBy: str(r.processedBy),
    processedAt: str(r.processedAt),
    createdAt: str(r.createdAt) ?? '',
    updatedAt: str(r.updatedAt),
    version: numOr0(r.version),
    guestAccessToken,
    invoice: isRecord(r.invoice) ? toInvoiceDetail(r.invoice) : null,
    histories,
  };
}

function toPreview(raw: unknown): InvoiceRequestPreview {
  const r: Loose = isRecord(raw) ? raw : {};
  const rawDeliveryInfos = r.deliveryInfos ?? r.delivery_infos;
  return {
    paymentId: numOr0(r.paymentId),
    paymentTransactionId: str(r.paymentTransactionId),
    paymentMethod: (str(r.paymentMethod) as PaymentMethod | null) ?? null,
    paymentStatus: (str(r.paymentStatus) as PaymentGatewayStatus | null) ?? null,
    paidAt: str(r.paidAt),
    branchId: num(r.branchId) ?? 1,
    branchName: str(r.branchName) ?? 'Chi nhánh',
    sellerName: str(r.sellerName) ?? 'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM',
    sellerTaxCode: str(r.sellerTaxCode) ?? '0318889999',
    sellerAddress: str(r.sellerAddress) ?? '',
    tableSessionId: num(r.tableSessionId),
    orderIds: Array.isArray(r.orderIds) ? r.orderIds.map((x) => numOr0(x)) : [],
    orderCodes: Array.isArray(r.orderCodes) ? r.orderCodes.map(String) : [],
    deliveryInfos: Array.isArray(rawDeliveryInfos)
      ? rawDeliveryInfos.filter(isRecord).map(toDeliveryInfoSnapshot)
      : [],
    subtotalAmount: numOr0(r.subtotalAmount),
    taxAmount: numOr0(r.taxAmount),
    totalAmount: numOr0(r.totalAmount),
    items: Array.isArray(r.items) ? r.items.map(toLineSnapshot) : [],
    canSubmitRequest: Boolean(r.canSubmitRequest),
    eligibilityMessage: str(r.eligibilityMessage),
    activeRequest: isRecord(r.activeRequest) ? toInvoiceRequestDetail(r.activeRequest) : null,
    existingInvoice: isRecord(r.existingInvoice) ? toInvoiceDetail(r.existingInvoice) : null,
  };
}

// ── Validation dùng chung ───────────────────────────────────────────────

const TAX_CODE_REGEX = /^\d{10}(-\d{3})?$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+()\-\s]{8,20}$/;

export function validateVatInvoiceForm(input: {
  companyName: string;
  taxCode: string;
  companyAddress: string;
  email: string;
  phone?: string | null;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.companyName.trim()) {
    errors.companyName = 'Vui lòng nhập tên doanh nghiệp.';
  }
  const tax = input.taxCode.trim();
  if (!tax) {
    errors.taxCode = 'Vui lòng nhập mã số thuế.';
  } else if (!TAX_CODE_REGEX.test(tax)) {
    errors.taxCode = 'Mã số thuế gồm 10 chữ số (hoặc 10 số + -XXX chi nhánh, ví dụ: 0312345678).';
  }
  if (!input.companyAddress.trim()) {
    errors.companyAddress = 'Vui lòng nhập địa chỉ đăng ký kinh doanh.';
  }
  const mail = input.email.trim();
  if (!mail) {
    errors.email = 'Vui lòng nhập email nhận hóa đơn.';
  } else if (!EMAIL_REGEX.test(mail)) {
    errors.email = 'Email nhận hóa đơn không đúng định dạng.';
  }
  const phone = input.phone?.trim() ?? '';
  if (phone && !PHONE_REGEX.test(phone)) {
    errors.phone = 'Số điện thoại không hợp lệ.';
  }
  return errors;
}

// ── Endpoints ────────────────────────────────────────────────────────────

export async function previewInvoiceRequest(
  params: { paymentId?: number | null; orderId?: number | null },
  ctx?: GuestInvoiceAuthCtx,
): Promise<InvoiceRequestPreview> {
  const hasToken = !!getAccessToken();
  const raw = await http.get<unknown>('/invoice-requests/preview', {
    auth: hasToken,
    headers: buildInvoiceHeaders({ ...ctx, paymentId: params.paymentId, orderId: params.orderId }),
    query: {
      payment_id: params.paymentId ?? undefined,
      order_id: params.orderId ?? undefined,
    },
    ...(ctx?.signal ? { signal: ctx.signal } : {}),
  });
  return toPreview(raw);
}

export async function submitInvoiceRequest(
  input: SubmitInvoiceRequestInput,
  ctx?: GuestInvoiceAuthCtx,
): Promise<InvoiceRequestDetail> {
  const hasToken = !!getAccessToken();
  const raw = await http.post<unknown>('/invoice-requests', input, {
    auth: hasToken,
    snake: true,
    headers: buildInvoiceHeaders({ ...ctx, paymentId: input.paymentId, orderId: input.orderId }),
    ...(ctx?.signal ? { signal: ctx.signal } : {}),
  });
  return toInvoiceRequestDetail(raw);
}

export async function createCashierInvoiceRequest(input: SubmitInvoiceRequestInput): Promise<InvoiceRequestDetail> {
  const raw = await http.post<unknown>('/invoice-requests/cashier', input, { snake: true });
  return toInvoiceRequestDetail(raw);
}

export async function getInvoiceRequestById(id: number, ctx?: GuestInvoiceAuthCtx): Promise<InvoiceRequestDetail> {
  const hasToken = !!getAccessToken();
  const raw = await http.get<unknown>(`/invoice-requests/${id}`, {
    auth: hasToken,
    headers: buildInvoiceHeaders(ctx),
    ...(ctx?.signal ? { signal: ctx.signal } : {}),
  });
  return toInvoiceRequestDetail(raw);
}

export async function getInvoiceRequestByPayment(
  paymentId: number,
  ctx?: GuestInvoiceAuthCtx,
): Promise<InvoiceRequestDetail> {
  const hasToken = !!getAccessToken();
  const raw = await http.get<unknown>(`/invoice-requests/by-payment/${paymentId}`, {
    auth: hasToken,
    headers: buildInvoiceHeaders({ ...ctx, paymentId }),
    ...(ctx?.signal ? { signal: ctx.signal } : {}),
  });
  return toInvoiceRequestDetail(raw);
}

export async function getInvoiceRequestByOrder(
  orderId: number,
  ctx?: GuestInvoiceAuthCtx,
): Promise<InvoiceRequestDetail> {
  const hasToken = !!getAccessToken();
  const raw = await http.get<unknown>(`/invoice-requests/by-order/${orderId}`, {
    auth: hasToken,
    headers: buildInvoiceHeaders({ ...ctx, orderId }),
    ...(ctx?.signal ? { signal: ctx.signal } : {}),
  });
  return toInvoiceRequestDetail(raw);
}

export async function supplementInvoiceRequest(
  id: number,
  input: SupplementInvoiceRequestInput,
  ctx?: GuestInvoiceAuthCtx,
): Promise<InvoiceRequestDetail> {
  const hasToken = !!getAccessToken();
  const raw = await http.put<unknown>(`/invoice-requests/${id}/supplement`, input, {
    auth: hasToken,
    snake: true,
    headers: buildInvoiceHeaders(ctx),
    ...(ctx?.signal ? { signal: ctx.signal } : {}),
  });
  return toInvoiceRequestDetail(raw);
}

export async function cancelInvoiceRequest(
  id: number,
  reason?: string,
  ctx?: GuestInvoiceAuthCtx,
): Promise<InvoiceRequestDetail> {
  const hasToken = !!getAccessToken();
  const raw = await http.post<unknown>(
    `/invoice-requests/${id}/cancel`,
    reason ? { reason } : {},
    {
      auth: hasToken,
      headers: buildInvoiceHeaders(ctx),
      ...(ctx?.signal ? { signal: ctx.signal } : {}),
    },
  );
  return toInvoiceRequestDetail(raw);
}

export interface SearchInvoiceRequestsParams {
  branchId?: number | null;
  status?: InvoiceRequestStatus | '';
  taxCode?: string;
  companyName?: string;
  transactionCode?: string;
  q?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  size?: number;
  signal?: AbortSignal;
}

export async function searchInvoiceRequests(
  params: SearchInvoiceRequestsParams = {},
): Promise<PaginatedList<InvoiceRequestDetail>> {
  const page = params.page ?? 1;
  const size = params.size ?? 20;
  const env = await http.getWithMeta<unknown>('/invoice-requests', {
    query: {
      branch_id: params.branchId ?? undefined,
      status: params.status || undefined,
      tax_code: params.taxCode?.trim() || undefined,
      company_name: params.companyName?.trim() || undefined,
      transaction_code: params.transactionCode?.trim() || undefined,
      q: params.q?.trim() || undefined,
      from_date: params.fromDate || undefined,
      to_date: params.toDate || undefined,
      page,
      size,
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });
  const rows = Array.isArray(env.data) ? env.data : [];
  const meta = isRecord(env.meta) ? env.meta : {};
  const totalItems = num(meta.totalItems ?? meta.total) ?? rows.length;
  const totalPages = num(meta.totalPages) ?? (totalItems > 0 ? Math.ceil(totalItems / size) : 0);
  return {
    items: rows.map(toInvoiceRequestDetail),
    page: num(meta.page) ?? page,
    size: num(meta.size) ?? size,
    totalItems,
    totalPages,
  };
}

export async function requestAdditionalInformation(
  id: number,
  input: { reason: string; version?: number },
): Promise<InvoiceRequestDetail> {
  const raw = await http.post<unknown>(`/invoice-requests/${id}/request-info`, input, { snake: true });
  return toInvoiceRequestDetail(raw);
}

export async function rejectInvoiceRequest(
  id: number,
  input: { reason: string; version?: number },
): Promise<InvoiceRequestDetail> {
  const raw = await http.post<unknown>(`/invoice-requests/${id}/reject`, input, { snake: true });
  return toInvoiceRequestDetail(raw);
}

export async function processInvoiceRequest(
  id: number,
  input: { version?: number; note?: string } = {},
): Promise<InvoiceRequestDetail> {
  const raw = await http.post<unknown>(`/invoice-requests/${id}/process`, input, { snake: true });
  return toInvoiceRequestDetail(raw);
}

export async function retryInvoiceRequest(
  id: number,
  input: { version?: number; note?: string } = {},
): Promise<InvoiceRequestDetail> {
  const raw = await http.post<unknown>(`/invoice-requests/${id}/retry`, input, { snake: true });
  return toInvoiceRequestDetail(raw);
}

export async function resendInvoiceEmail(id: number): Promise<InvoiceRequestDetail> {
  const raw = await http.post<unknown>(`/invoice-requests/${id}/resend-email`, {});
  return toInvoiceRequestDetail(raw);
}

export async function getInvoiceStatistics(params: {
  branchId?: number | null;
  fromDate?: string;
  toDate?: string;
  signal?: AbortSignal;
} = {}): Promise<InvoiceStatistics> {
  const raw = await http.get<unknown>('/invoice-requests/statistics', {
    query: {
      branch_id: params.branchId ?? undefined,
      from_date: params.fromDate || undefined,
      to_date: params.toDate || undefined,
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });
  const r: Loose = isRecord(raw) ? raw : {};
  const byStatusRaw = isRecord(r.requestsByStatus) ? r.requestsByStatus : {};
  const requestsByStatus: Record<string, number> = {};
  for (const [k, v] of Object.entries(byStatusRaw)) {
    requestsByStatus[k.toUpperCase()] = numOr0(v);
  }
  const dailyStats: DailyInvoiceStat[] = Array.isArray(r.dailyStats)
    ? r.dailyStats.filter(isRecord).map((d) => ({
        date: str(d.date) ?? '',
        requestCount: numOr0(d.requestCount),
        issuedCount: numOr0(d.issuedCount),
        subtotalAmount: numOr0(d.subtotalAmount),
        taxAmount: numOr0(d.taxAmount),
        totalAmount: numOr0(d.totalAmount),
      }))
    : [];
  const branchStats: BranchInvoiceStat[] = Array.isArray(r.branchStats)
    ? r.branchStats.filter(isRecord).map((b) => ({
        branchId: num(b.branchId) ?? 1,
        branchName: str(b.branchName) ?? 'Chi nhánh',
        pendingCount: numOr0(b.pendingCount),
        failedCount: numOr0(b.failedCount),
        issuedCount: numOr0(b.issuedCount),
        subtotalAmount: numOr0(b.subtotalAmount),
        taxAmount: numOr0(b.taxAmount),
        totalAmount: numOr0(b.totalAmount),
      }))
    : [];

  return {
    branchId: num(r.branchId),
    totalRequests: numOr0(r.totalRequests),
    pendingCount: numOr0(r.pendingCount),
    needInfoCount: numOr0(r.needInfoCount),
    processingCount: numOr0(r.processingCount),
    issuedRequestCount: numOr0(r.issuedRequestCount),
    failedCount: numOr0(r.failedCount),
    rejectedCount: numOr0(r.rejectedCount),
    cancelledCount: numOr0(r.cancelledCount),
    totalIssuedInvoices: numOr0(r.totalIssuedInvoices),
    totalSubtotalAmount: numOr0(r.totalSubtotalAmount),
    totalTaxAmount: numOr0(r.totalTaxAmount),
    totalInvoiceAmount: numOr0(r.totalInvoiceAmount),
    requestsByStatus,
    dailyStats,
    branchStats,
  };
}

export async function searchIssuedInvoices(params: {
  branchId?: number | null;
  status?: string;
  q?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  size?: number;
  signal?: AbortSignal;
} = {}): Promise<PaginatedList<InvoiceDetail>> {
  const page = params.page ?? 1;
  const size = params.size ?? 20;
  const env = await http.getWithMeta<unknown>('/invoices', {
    query: {
      branch_id: params.branchId ?? undefined,
      status: params.status || undefined,
      q: params.q?.trim() || undefined,
      from_date: params.fromDate || undefined,
      to_date: params.toDate || undefined,
      page,
      size,
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });
  const rows = Array.isArray(env.data) ? env.data : [];
  const meta = isRecord(env.meta) ? env.meta : {};
  const totalItems = num(meta.totalItems ?? meta.total) ?? rows.length;
  const totalPages = num(meta.totalPages) ?? (totalItems > 0 ? Math.ceil(totalItems / size) : 0);
  return {
    items: rows.map(toInvoiceDetail),
    page: num(meta.page) ?? page,
    size: num(meta.size) ?? size,
    totalItems,
    totalPages,
  };
}

function toProviderConfig(raw: unknown): InvoiceProviderConfigItem {
  const r: Loose = isRecord(raw) ? raw : {};
  return {
    id: numOr0(r.id),
    providerCode: str(r.providerCode) ?? 'MOCK',
    providerName: str(r.providerName) ?? 'Mock Provider',
    branchId: num(r.branchId),
    enabled: Boolean(r.enabled),
    isActiveDefault: Boolean(r.isActiveDefault),
    credentialsConfigured: Boolean(r.credentialsConfigured),
    apiBaseUrl: str(r.apiBaseUrl),
    sellerName: str(r.sellerName) ?? '',
    sellerTaxCode: str(r.sellerTaxCode) ?? '',
    sellerAddress: str(r.sellerAddress) ?? '',
    sellerPhone: str(r.sellerPhone),
    sellerEmail: str(r.sellerEmail),
    invoiceSymbol: str(r.invoiceSymbol) ?? '1C26TAA',
    templateCode: str(r.templateCode) ?? '1/001',
    defaultFoodVatRate: num(r.defaultFoodVatRate) ?? 8,
    defaultServiceVatRate: num(r.defaultServiceVatRate) ?? 8,
    mockMode: ((str(r.mockMode) ?? 'SUCCESS') as MockProviderMode),
    timeoutMs: num(r.timeoutMs) ?? 10000,
    updatedBy: str(r.updatedBy),
    updatedAt: str(r.updatedAt),
  };
}

export async function listInvoiceProviders(signal?: AbortSignal): Promise<InvoiceProviderConfigItem[]> {
  const raw = await http.get<unknown>('/invoice-providers', signal ? { signal } : {});
  return Array.isArray(raw) ? raw.map(toProviderConfig) : [];
}

export async function updateInvoiceProvider(
  providerCode: string,
  payload: Partial<{
    enabled: boolean;
    isActiveDefault: boolean;
    apiBaseUrl: string;
    sellerName: string;
    sellerTaxCode: string;
    sellerAddress: string;
    sellerPhone: string;
    sellerEmail: string;
    invoiceSymbol: string;
    templateCode: string;
    defaultFoodVatRate: number;
    defaultServiceVatRate: number;
    mockMode: MockProviderMode;
    timeoutMs: number;
  }>,
): Promise<InvoiceProviderConfigItem> {
  const raw = await http.put<unknown>(`/invoice-providers/${providerCode}`, payload, { snake: true });
  return toProviderConfig(raw);
}

export async function downloadInvoiceFile(
  invoiceId: number,
  format: 'pdf' | 'xml' = 'pdf',
  opts?: {
    lookupCode?: string | null;
    sessionCode?: string | null;
    paymentId?: number | null;
    orderId?: number | null;
  },
): Promise<Blob> {
  const token = getAccessToken();
  const runtimeBase = typeof window !== 'undefined' ? window.__SMART_CAFE_CONFIG__?.apiBaseUrl : undefined;
  const base = (runtimeBase || import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
  const qs = opts?.lookupCode ? `?lookup_code=${encodeURIComponent(opts.lookupCode)}` : '';
  const targetUrl = `${base}/invoices/${invoiceId}/${format}${qs}`;

  const headers: Record<string, string> = buildInvoiceHeaders({
    sessionCode: opts?.sessionCode,
    paymentId: opts?.paymentId,
    orderId: opts?.orderId,
  });
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(targetUrl, { headers });
  if (!res.ok) {
    throw new ApiError(res.status, {
      code: res.status === 403 ? 'FORBIDDEN' : 'DOWNLOAD_FAILED',
      message: `Không thể tải file ${format.toUpperCase()} hóa đơn (HTTP ${res.status})`,
    });
  }
  return res.blob();
}
