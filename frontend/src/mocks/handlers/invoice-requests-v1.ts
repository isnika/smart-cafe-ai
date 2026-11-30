import { http, HttpResponse } from 'msw';
import type {
  InvoiceLineSnapshot,
  InvoiceProviderConfigItem,
  InvoiceRequestDetail,
  InvoiceRequestPreview,
  InvoiceRequestStatus,
  InvoiceStatistics,
} from '@/shared/api/invoice-request';
import type { Invoice, InvoiceItem, OrderDetail, Payment } from '@/shared/types';
import { db, nowNaive, type MockInvoiceRecord } from '../db';
import { buildInvoiceDetail } from '../payment-service';
import { envelopeError, fail, guardedV1, ok, readJson, url } from '../utils';
import { MOCK_BRANCHES } from './branch';
import { accountFromRequest, type MockAccount } from './identity';

type Loose = Record<string, unknown>;
const TAX_REGEX = /^\d{10}(-\d{3})?$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const guestTokensByReqId = new Map<number, string>();

const CAN_TRANSITION: Record<InvoiceRequestStatus, InvoiceRequestStatus[]> = {
  PENDING: ['PROCESSING', 'NEED_INFORMATION', 'REJECTED', 'CANCELLED'],
  NEED_INFORMATION: ['PENDING', 'CANCELLED'],
  PROCESSING: ['ISSUED', 'FAILED'],
  FAILED: ['PROCESSING'],
  ISSUED: [],
  REJECTED: [],
  CANCELLED: [],
};

function assertTransition(from: InvoiceRequestStatus, to: InvoiceRequestStatus): void {
  if (!CAN_TRANSITION[from].includes(to)) {
    fail(409, 'INVALID_STATE_TRANSITION', `Không thể chuyển trạng thái từ ${from} sang ${to}`);
  }
}

function activeProvider(): InvoiceProviderConfigItem {
  return db.invoiceProviders.find((p) => p.isActiveDefault && p.enabled) ?? db.invoiceProviders[0]!;
}

function accountBranchId(acc: MockAccount): number {
  const profile = db.staffProfiles.find((s) => s.userId === acc.id && s.status === 'Active');
  return profile?.branchId ?? 1;
}

function resolveScopedBranch(acc: MockAccount | null, requestedBranchId: number | null): number | null {
  if (!acc) fail(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập');
  if (acc.roleName === 'Admin') return requestedBranchId;
  if (acc.roleName !== 'Staff' && acc.roleName !== 'Manager') {
    fail(403, 'FORBIDDEN', 'Bạn không có quyền truy cập chức năng này');
  }
  const ownBranch = accountBranchId(acc);
  if (requestedBranchId !== null && requestedBranchId !== ownBranch) {
    fail(403, 'FORBIDDEN_BRANCH', `Bạn chỉ được phép truy cập dữ liệu chi nhánh #${ownBranch}`);
  }
  return ownBranch;
}

function requireCashierOfBranch(request: Request, targetBranchId: number): MockAccount {
  const acc = accountFromRequest(request);
  if (!acc) fail(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập');
  if (acc.roleName !== 'Staff') {
    fail(403, 'FORBIDDEN', 'Chỉ Thu ngân thuộc chi nhánh mới được xử lý/phát hành hóa đơn VAT');
  }
  const ownBranch = accountBranchId(acc);
  if (ownBranch !== targetBranchId) {
    fail(403, 'FORBIDDEN_BRANCH', 'Thu ngân không có quyền xử lý yêu cầu của chi nhánh khác');
  }
  return acc;
}

function ordersForPayment(payment: Payment): OrderDetail[] {
  const oids = db.allocations.filter((a) => a.paymentId === payment.id).map((a) => a.orderId);
  return db.orders.filter((o) => oids.includes(o.id));
}

function verifyCustomerOrGuest(
  request: Request,
  payment: Payment | undefined,
  orders: OrderDetail[],
  existingReq?: InvoiceRequestDetail | null,
): boolean {
  const acc = accountFromRequest(request);
  const sessionCode = request.headers.get('X-Table-Session-Code');
  const accessToken = request.headers.get('X-Invoice-Access-Token');

  if (existingReq && accessToken) {
    const saved = guestTokensByReqId.get(existingReq.id);
    if (saved && saved === accessToken) return true;
  }

  if (acc && acc.roleName === 'Customer') {
    if (existingReq && existingReq.customerId === acc.id) return true;
    if (payment && payment.createdBy === acc.id) return true;
    if (orders.length > 0 && orders.every((o) => o.userId === acc.id)) return true;
  }

  if (sessionCode) {
    const session = db.sessions.find((s) => s.sessionCode === sessionCode);
    if (session) {
      if (orders.length > 0 && orders.every((o) => o.tableSessionId === session.id)) return true;
    }
  }
  return false;
}

function buildSnapshots(payment: Payment, orders: OrderDetail[]): {
  items: InvoiceLineSnapshot[];
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
} {
  const netPaid = Math.max(0, payment.amount - payment.refundedAmount);
  const raw: { orderId: number | null; orderCode: string | null; productId: number | null; desc: string; unit: string; qty: number; gross: number; vatRate: number }[] = [];
  const cfg = activeProvider();

  for (const o of orders) {
    for (const it of o.items) {
      const seed = db.products.find((p) => p.product.id === it.productId);
      const vatRate = it.lineTotal === 0 ? 0 : seed?.product.categoryId === 4 ? 10 : cfg.defaultFoodVatRate;
      const prefix = orders.length > 1 ? `[${o.orderCode}] ` : '';
      raw.push({
        orderId: o.id,
        orderCode: o.orderCode,
        productId: it.productId,
        desc: `${prefix}${it.productName}${it.variantName !== 'Standard' ? ` (${it.variantName})` : ''}`,
        unit: 'Món',
        qty: it.quantity,
        gross: it.lineTotal,
        vatRate,
      });
    }
    if (o.deliveryFee > 0) {
      raw.push({
        orderId: o.id,
        orderCode: o.orderCode,
        productId: null,
        desc: 'Phí dịch vụ giao hàng',
        unit: 'Chuyến',
        qty: 1,
        gross: o.deliveryFee,
        vatRate: cfg.defaultServiceVatRate,
      });
    }
  }

  if (raw.length === 0) {
    raw.push({
      orderId: null,
      orderCode: null,
      productId: null,
      desc: `Dịch vụ ẩm thực Smart Café (GD #${payment.id})`,
      unit: 'Lần',
      qty: 1,
      gross: netPaid,
      vatRate: cfg.defaultFoodVatRate,
    });
  }

  const rawSum = raw.reduce((s, r) => s + r.gross, 0);
  let running = 0;
  let subtotalAmount = 0;
  let taxAmount = 0;
  const items: InvoiceLineSnapshot[] = raw.map((r, idx) => {
    const isLast = idx === raw.length - 1;
    const total = rawSum <= 0 ? (isLast ? netPaid : 0) : isLast ? Math.max(0, netPaid - running) : Math.round((r.gross * netPaid) / rawSum);
    if (!isLast) running += total;
    const sub = r.vatRate > 0 ? Math.round(total / (1 + r.vatRate / 100)) : total;
    const vat = total - sub;
    subtotalAmount += sub;
    taxAmount += vat;
    return {
      lineNo: idx + 1,
      orderId: r.orderId,
      orderCode: r.orderCode,
      productId: r.productId,
      description: r.desc,
      unit: r.unit,
      quantity: r.qty,
      unitPrice: r.qty > 0 ? Math.round(sub / r.qty) : sub,
      subtotalAmount: sub,
      vatRate: r.vatRate,
      vatAmount: vat,
      totalAmount: total,
    };
  });

  return { items, subtotalAmount, taxAmount, totalAmount: subtotalAmount + taxAmount };
}

function resolvePayment(paymentIdRaw: number | null, orderIdRaw: number | null): Payment {
  if (paymentIdRaw) {
    const p = db.payments.find((x) => x.id === paymentIdRaw);
    if (!p) fail(404, 'PAYMENT_NOT_FOUND', `Không tìm thấy giao dịch #${paymentIdRaw}`);
    return p;
  }
  if (orderIdRaw) {
    const allocs = db.allocations.filter((a) => a.orderId === orderIdRaw).map((a) => a.paymentId);
    const list = db.payments.filter((p) => allocs.includes(p.id));
    if (list.length === 0) {
      // Nếu đơn seed có paymentStatus === 'Paid' nhưng chưa có record payment trong mock, tạo giao dịch đồng bộ để không chặn preview
      const order = db.orders.find((o) => o.id === orderIdRaw);
      if (order && (order.paymentStatus === 'Paid' || order.paymentStatus === 'Partially_Refunded')) {
        const id = ++db.seq.payment;
        const at = order.updatedAt || nowNaive();
        const seededPay: Payment = {
          id,
          branchId: order.branchId,
          cashierShiftId: null,
          idempotencyKey: `auto-seed-${order.id}`,
          paymentMethod: 'VNPay',
          amount: order.finalAmount,
          refundedAmount: 0,
          cashReceived: null,
          changeAmount: null,
          collectedBy: null,
          transactionId: `TXN-${order.id}`,
          status: 'Success',
          expiresAt: null,
          paidAt: at,
          createdBy: order.userId,
          createdAt: at,
          updatedAt: at,
        };
        db.payments.push(seededPay);
        db.allocations.push({ id: ++db.seq.allocation, paymentId: id, orderId: order.id, allocatedAmount: order.finalAmount, createdAt: at });
        return seededPay;
      }
      fail(404, 'PAYMENT_NOT_FOUND', `Đơn hàng #${orderIdRaw} chưa có giao dịch thanh toán`);
    }
    return list.find((p) => p.status === 'Success') ?? list[0]!;
  }
  return fail(400, 'VALIDATION_ERROR', 'Phải cung cấp payment_id hoặc order_id');
}

function validateForm(body: Loose): {
  companyName: string;
  taxCode: string;
  companyAddress: string;
  buyerName: string | null;
  email: string;
  phone: string | null;
  note: string | null;
} {
  const companyName = typeof body.company_name === 'string' ? body.company_name.trim() : '';
  const taxCode = typeof body.tax_code === 'string' ? body.tax_code.trim() : '';
  const companyAddress = typeof body.company_address === 'string' ? body.company_address.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const buyerName = typeof body.buyer_name === 'string' && body.buyer_name.trim() ? body.buyer_name.trim() : null;
  const phone = typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : null;
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;

  if (!companyName) fail(400, 'VALIDATION_ERROR', 'Tên doanh nghiệp là bắt buộc');
  if (!TAX_REGEX.test(taxCode)) fail(400, 'INVALID_TAX_CODE', 'Mã số thuế không hợp lệ (10 số hoặc 10 số + -XXX)');
  if (!companyAddress) fail(400, 'VALIDATION_ERROR', 'Địa chỉ đăng ký kinh doanh là bắt buộc');
  if (!EMAIL_REGEX.test(email)) fail(400, 'INVALID_EMAIL', 'Email nhận hóa đơn không đúng định dạng');
  return { companyName, taxCode, companyAddress, buyerName, email, phone, note };
}

function executeMockIssue(req: InvoiceRequestDetail, cashierId: string, isRetry: boolean): InvoiceRequestDetail {
  const prev = req.status;
  req.status = 'PROCESSING';
  req.acceptedBy = req.acceptedBy ?? cashierId;
  req.version += 1;
  req.histories.push({
    id: req.histories.length + 1,
    invoiceRequestId: req.id,
    previousStatus: prev,
    newStatus: 'PROCESSING',
    action: isRetry ? 'RETRY_STARTED' : 'PROCESSING_STARTED',
    changedBy: cashierId,
    changedByRole: 'CASHIER',
    reason: isRetry ? 'Thu ngân đối soát và thử lại phát hành hóa đơn' : 'Thu ngân xác nhận xử lý phát hành hóa đơn',
    createdAt: nowNaive(),
  });

  const cfg = activeProvider();
  const ref = `SC-VAT-${req.id}-${req.paymentId}`;
  const noteUpper = (req.note ?? '').toUpperCase();

  let issuedNumber: string;
  let lookupCode: string;
  let issuedAt: string;
  let reconciled = false;

  const remote = db.mockProviderIssuedByRef[ref];
  if (remote) {
    issuedNumber = remote.invoiceNumber;
    lookupCode = remote.lookupCode;
    issuedAt = remote.issuedAt;
    reconciled = true;
  } else {
    const mode = noteUpper.includes('[SIM_FAIL]')
      ? 'FAIL'
      : noteUpper.includes('[SIM_TIMEOUT_ISSUED]')
        ? 'TIMEOUT_ALREADY_ISSUED'
        : noteUpper.includes('[SIM_TIMEOUT]')
          ? 'TIMEOUT_WITHOUT_ISSUE'
          : cfg.mockMode;

    if (mode === 'FAIL' || mode === 'TIMEOUT_WITHOUT_ISSUE') {
      req.status = 'FAILED';
      req.failureReason = mode === 'FAIL'
        ? 'Nhà cung cấp hóa đơn mô phỏng từ chối phát hành (FAIL)'
        : 'Quá thời gian chờ phản hồi từ nhà cung cấp (TIMEOUT_WITHOUT_ISSUE)';
      req.processedBy = cashierId;
      req.processedAt = nowNaive();
      req.histories.push({
        id: req.histories.length + 1,
        invoiceRequestId: req.id,
        previousStatus: 'PROCESSING',
        newStatus: 'FAILED',
        action: mode,
        changedBy: cashierId,
        changedByRole: 'CASHIER',
        reason: req.failureReason,
        createdAt: nowNaive(),
      });
      return req;
    }

    const seq = ++db.seq.invoice;
    issuedNumber = String(1000 + seq).padStart(7, '0');
    lookupCode = `SIM-${String(seq).padStart(8, '0')}`;
    issuedAt = nowNaive();
    db.mockProviderIssuedByRef[ref] = { invoiceNumber: issuedNumber, lookupCode, issuedAt };

    if (mode === 'TIMEOUT_ALREADY_ISSUED') {
      req.status = 'FAILED';
      req.failureReason = 'Quá thời gian chờ phản hồi từ nhà cung cấp hóa đơn (TIMEOUT_ALREADY_ISSUED)';
      req.processedBy = cashierId;
      req.processedAt = issuedAt;
      req.histories.push({
        id: req.histories.length + 1,
        invoiceRequestId: req.id,
        previousStatus: 'PROCESSING',
        newStatus: 'FAILED',
        action: 'PROVIDER_TIMEOUT',
        changedBy: cashierId,
        changedByRole: 'CASHIER',
        reason: req.failureReason,
        createdAt: issuedAt,
      });
      return req;
    }
  }

  // Nếu trước đó giao dịch đã có hóa đơn bán lẻ -> chuyển hóa đơn cũ sang Replaced
  const priorRec = db.invoices.find((r) => r.paymentId === req.paymentId && r.invoice.status === 'Issued');
  if (priorRec) {
    priorRec.invoice.status = 'Replaced';
  }

  const invId = ++db.seq.invoice;
  const invItems: InvoiceItem[] = req.items.map((s) => ({
    id: ++db.seq.invoiceItem,
    invoiceId: invId,
    lineNo: s.lineNo,
    description: s.description,
    unit: s.unit,
    quantity: s.quantity,
    unitPrice: s.unitPrice,
    amount: s.totalAmount,
    vatRate: s.vatRate,
  }));

  const invoice: Invoice = {
    id: invId,
    invoiceNumber: issuedNumber,
    symbol: cfg.invoiceSymbol,
    templateCode: cfg.templateCode,
    buyerName: req.companyName,
    buyerTaxCode: req.taxCode,
    buyerAddress: req.companyAddress,
    email: req.email,
    subtotalAmount: req.subtotalAmount,
    vatRate: req.items[0]?.vatRate ?? 8,
    vatAmount: req.taxAmount,
    totalAmount: req.totalAmount,
    lookupCode,
    pdfUrl: `/api/v1/invoices/${invId}/pdf`,
    status: 'Issued',
    relatedInvoiceId: priorRec ? priorRec.invoice.id : null,
    relationType: priorRec ? 'Replace' : null,
    issuedAt,
    createdAt: issuedAt,
  };

  const rec: MockInvoiceRecord = {
    invoice,
    paymentId: req.paymentId,
    orderIds: req.orderIds,
    items: invItems,
    createdBy: req.customerId ?? cashierId,
  };
  db.invoices.push(rec);

  const emailFailed = req.email.toLowerCase().includes('fail-email') || noteUpper.includes('[SIM_EMAIL_FAIL]');
  req.status = 'ISSUED';
  req.failureReason = null;
  req.processedBy = cashierId;
  req.processedAt = issuedAt;
  req.emailStatus = emailFailed ? 'FAILED' : 'SENT';
  req.emailSentAt = emailFailed ? null : issuedAt;
  req.emailLastError = emailFailed ? `Không thể gửi email tới ${req.email} (lỗi SMTP mô phỏng)` : null;
  req.invoice = buildInvoiceDetail(rec);
  req.histories.push({
    id: req.histories.length + 1,
    invoiceRequestId: req.id,
    previousStatus: 'PROCESSING',
    newStatus: 'ISSUED',
    action: reconciled ? 'RECONCILED_AND_ISSUED' : priorRec ? 'REPLACED_AND_ISSUED' : 'ISSUED',
    changedBy: cashierId,
    changedByRole: 'CASHIER',
    reason: reconciled
      ? `Đối soát thành công hóa đơn #${issuedNumber} từ nhà cung cấp (không phát hành trùng)`
      : `Phát hành hóa đơn VAT mô phỏng số ${issuedNumber}`,
    createdAt: issuedAt,
  });
  return req;
}

export const invoiceRequestsV1Handlers = [
  http.get(url('/invoice-requests/preview'), guardedV1(({ request }) => {
    const q = new URL(request.url).searchParams;
    const paymentId = q.get('payment_id') ? Number(q.get('payment_id')) : null;
    const orderId = q.get('order_id') ? Number(q.get('order_id')) : null;
    const payment = resolvePayment(paymentId, orderId);
    const orders = ordersForPayment(payment);
    const latestReq = [...db.vatInvoiceRequests].reverse().find((r) => r.paymentId === payment.id) ?? null;

    const acc = accountFromRequest(request);
    if (acc && ['Staff', 'Manager', 'Admin'].includes(acc.roleName)) {
      resolveScopedBranch(acc, payment.branchId);
    } else if (!verifyCustomerOrGuest(request, payment, orders, latestReq)) {
      if (!acc) return envelopeError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập hoặc cung cấp phiên QR hợp lệ');
      return envelopeError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập giao dịch này');
    }

    const activeReq = latestReq && latestReq.status !== 'REJECTED' && latestReq.status !== 'CANCELLED' ? latestReq : null;
    const existingRec = db.invoices.find((r) => r.paymentId === payment.id && r.invoice.status === 'Issued');
    const existingDetail = existingRec ? buildInvoiceDetail(existingRec) : null;
    const breakdown = buildSnapshots(payment, orders);
    const cfg = activeProvider();

    const isPaid = payment.status === 'Success' && payment.amount > payment.refundedAmount;
    const hasVatInv = !!existingDetail?.buyerTaxCode;
    const canSubmitRequest = isPaid && !activeReq && !hasVatInv;

    const preview: InvoiceRequestPreview = {
      paymentId: payment.id,
      paymentTransactionId: payment.transactionId ?? null,
      paymentMethod: payment.paymentMethod,
      paymentStatus: payment.status,
      paidAt: payment.paidAt ?? null,
      branchId: payment.branchId,
      branchName: `Chi nhánh #${payment.branchId}`,
      sellerName: cfg.sellerName,
      sellerTaxCode: cfg.sellerTaxCode,
      sellerAddress: cfg.sellerAddress,
      tableSessionId: orders[0]?.tableSessionId ?? null,
      orderIds: orders.map((o) => o.id),
      orderCodes: orders.map((o) => o.orderCode),
      subtotalAmount: breakdown.subtotalAmount,
      taxAmount: breakdown.taxAmount,
      totalAmount: breakdown.totalAmount,
      items: breakdown.items,
      canSubmitRequest,
      eligibilityMessage: !isPaid
        ? 'Giao dịch chưa thanh toán thành công nên chưa thể yêu cầu xuất hóa đơn VAT.'
        : activeReq
          ? `Giao dịch đã có yêu cầu #${activeReq.requestCode} (${activeReq.status}).`
          : null,
      activeRequest: activeReq,
      existingInvoice: existingDetail,
    };
    return ok(preview);
  })),

  http.post(url('/invoice-requests'), guardedV1(async ({ request }) => {
    const body = (await readJson(request)) as Loose;
    const validated = validateForm(body);
    const payment = resolvePayment(
      typeof body.payment_id === 'number' ? body.payment_id : null,
      typeof body.order_id === 'number' ? body.order_id : null,
    );
    if (payment.status !== 'Success') {
      return envelopeError(409, 'PAYMENT_NOT_COMPLETED', 'Chỉ cho phép yêu cầu xuất hóa đơn sau khi thanh toán thành công');
    }
    const orders = ordersForPayment(payment);
    if (!verifyCustomerOrGuest(request, payment, orders, null)) {
      const acc = accountFromRequest(request);
      if (!acc) return envelopeError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập hoặc sử dụng phiên QR tại bàn hợp lệ');
      return envelopeError(403, 'FORBIDDEN', 'Bạn không có quyền yêu cầu xuất hóa đơn cho giao dịch này');
    }

    const dup = db.vatInvoiceRequests.find(
      (r) => r.paymentId === payment.id && r.status !== 'REJECTED' && r.status !== 'CANCELLED',
    );
    if (dup) {
      return envelopeError(409, 'INVOICE_REQUEST_ALREADY_EXISTS', `Giao dịch đã có yêu cầu #${dup.requestCode} đang hoạt động`);
    }

    const acc = accountFromRequest(request);
    const breakdown = buildSnapshots(payment, orders);
    const id = db.vatInvoiceRequests.length + 1;
    const at = nowNaive();
    const guestToken = acc ? null : `iat_mock_${id}_${payment.id}`;

    const created: InvoiceRequestDetail = {
      id,
      requestCode: `IR-20261130-${String(id).padStart(4, '0')}`,
      paymentId: payment.id,
      paymentTransactionId: payment.transactionId ?? null,
      paymentMethod: payment.paymentMethod,
      paymentStatus: payment.status,
      paidAt: payment.paidAt ?? null,
      branchId: payment.branchId,
      branchName: `Chi nhánh #${payment.branchId}`,
      tableSessionId: orders[0]?.tableSessionId ?? null,
      orderIds: orders.map((o) => o.id),
      orderCodes: orders.map((o) => o.orderCode),
      customerId: acc?.id ?? orders[0]?.userId ?? null,
      companyName: validated.companyName,
      taxCode: validated.taxCode,
      companyAddress: validated.companyAddress,
      buyerName: validated.buyerName,
      email: validated.email,
      phone: validated.phone,
      note: validated.note,
      subtotalAmount: breakdown.subtotalAmount,
      taxAmount: breakdown.taxAmount,
      totalAmount: breakdown.totalAmount,
      items: breakdown.items,
      status: 'PENDING',
      rejectionReason: null,
      informationRequiredReason: null,
      failureReason: null,
      emailStatus: 'NOT_SENT',
      emailSentAt: null,
      emailLastError: null,
      requestedAt: at,
      acceptedBy: null,
      processedBy: null,
      processedAt: null,
      createdAt: at,
      updatedAt: at,
      version: 0,
      guestAccessToken: guestToken,
      invoice: null,
      histories: [
        {
          id: 1,
          invoiceRequestId: id,
          previousStatus: null,
          newStatus: 'PENDING',
          action: 'SUBMITTED',
          changedBy: acc?.id ?? 'QR_GUEST',
          changedByRole: acc ? 'CUSTOMER' : 'GUEST',
          reason: 'Khách hàng gửi yêu cầu xuất hóa đơn điện tử VAT',
          createdAt: at,
        },
      ],
    };

    if (guestToken) guestTokensByReqId.set(id, guestToken);
    db.vatInvoiceRequests.push(created);
    return ok(created, null, { status: 201 });
  })),

  http.post(url('/invoice-requests/cashier'), guardedV1(async ({ request }) => {
    const body = (await readJson(request)) as Loose;
    const validated = validateForm(body);
    const payment = resolvePayment(
      typeof body.payment_id === 'number' ? body.payment_id : null,
      typeof body.order_id === 'number' ? body.order_id : null,
    );
    const cashier = requireCashierOfBranch(request, payment.branchId);
    if (payment.status !== 'Success') {
      return envelopeError(409, 'PAYMENT_NOT_COMPLETED', 'Giao dịch chưa thanh toán thành công');
    }
    const dup = db.vatInvoiceRequests.find(
      (r) => r.paymentId === payment.id && r.status !== 'REJECTED' && r.status !== 'CANCELLED',
    );
    if (dup) {
      return envelopeError(409, 'INVOICE_REQUEST_ALREADY_EXISTS', `Giao dịch đã có yêu cầu #${dup.requestCode}`);
    }

    const orders = ordersForPayment(payment);
    const breakdown = buildSnapshots(payment, orders);
    const id = db.vatInvoiceRequests.length + 1;
    const at = nowNaive();
    const created: InvoiceRequestDetail = {
      id,
      requestCode: `IR-20261130-${String(id).padStart(4, '0')}`,
      paymentId: payment.id,
      paymentTransactionId: payment.transactionId ?? null,
      paymentMethod: payment.paymentMethod,
      paymentStatus: payment.status,
      paidAt: payment.paidAt ?? null,
      branchId: payment.branchId,
      branchName: `Chi nhánh #${payment.branchId}`,
      tableSessionId: orders[0]?.tableSessionId ?? null,
      orderIds: orders.map((o) => o.id),
      orderCodes: orders.map((o) => o.orderCode),
      customerId: orders[0]?.userId ?? null,
      companyName: validated.companyName,
      taxCode: validated.taxCode,
      companyAddress: validated.companyAddress,
      buyerName: validated.buyerName,
      email: validated.email,
      phone: validated.phone,
      note: validated.note,
      subtotalAmount: breakdown.subtotalAmount,
      taxAmount: breakdown.taxAmount,
      totalAmount: breakdown.totalAmount,
      items: breakdown.items,
      status: 'PENDING',
      rejectionReason: null,
      informationRequiredReason: null,
      failureReason: null,
      emailStatus: 'NOT_SENT',
      emailSentAt: null,
      emailLastError: null,
      requestedAt: at,
      acceptedBy: cashier.id,
      processedBy: null,
      processedAt: null,
      createdAt: at,
      updatedAt: at,
      version: 0,
      invoice: null,
      histories: [
        {
          id: 1,
          invoiceRequestId: id,
          previousStatus: null,
          newStatus: 'PENDING',
          action: 'CREATED_BY_CASHIER',
          changedBy: cashier.id,
          changedByRole: 'CASHIER',
          reason: 'Thu ngân tạo yêu cầu xuất hóa đơn thay cho khách tại quầy',
          createdAt: at,
        },
      ],
    };
    db.vatInvoiceRequests.push(created);
    if (body.issue_immediately) {
      executeMockIssue(created, cashier.id, false);
    }
    return ok(created, null, { status: 201 });
  })),

  http.get(url('/invoice-requests/statistics'), guardedV1(({ request }) => {
    const acc = accountFromRequest(request) ?? null;
    const q = new URL(request.url).searchParams;
    const reqBranch = q.get('branch_id') ? Number(q.get('branch_id')) : null;
    const scopedBranch = resolveScopedBranch(acc, reqBranch);
    const fromDate = q.get('from_date');
    const toDate = q.get('to_date');

    const inDateRange = (ts: string | null | undefined): boolean => {
      if (!ts) return true;
      const d = ts.slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };

    const list = db.vatInvoiceRequests.filter(
      (r) => (scopedBranch === null || r.branchId === scopedBranch) && inDateRange(r.requestedAt),
    );
    const byStatus: Record<string, number> = {
      PENDING: 0,
      NEED_INFORMATION: 0,
      PROCESSING: 0,
      ISSUED: 0,
      FAILED: 0,
      REJECTED: 0,
      CANCELLED: 0,
    };
    for (const r of list) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;

    const issuedReqs = list.filter((r) => r.status === 'ISSUED');
    const totalSubtotalAmount = issuedReqs.reduce((s, r) => s + r.subtotalAmount, 0);
    const totalTaxAmount = issuedReqs.reduce((s, r) => s + r.taxAmount, 0);
    const totalInvoiceAmount = issuedReqs.reduce((s, r) => s + r.totalAmount, 0);

    // Group dailyStats by YYYY-MM-DD
    const dailyMap = new Map<string, { requestCount: number; issuedCount: number; subtotalAmount: number; taxAmount: number; totalAmount: number }>();
    for (const r of list) {
      const day = (r.requestedAt || nowNaive()).slice(0, 10);
      const cur = dailyMap.get(day) ?? { requestCount: 0, issuedCount: 0, subtotalAmount: 0, taxAmount: 0, totalAmount: 0 };
      cur.requestCount += 1;
      if (r.status === 'ISSUED') {
        cur.issuedCount += 1;
        cur.subtotalAmount += r.subtotalAmount;
        cur.taxAmount += r.taxAmount;
        cur.totalAmount += r.totalAmount;
      }
      dailyMap.set(day, cur);
    }
    const dailyStats = Array.from(dailyMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, v]) => ({ date, ...v }));

    // Group branchStats across scoped or all known branches
    const branchIds = scopedBranch !== null
      ? [scopedBranch]
      : Array.from(new Set([1, 2, ...MOCK_BRANCHES.map((b) => b.id), ...list.map((r) => r.branchId)])).sort((a, b) => a - b);
    const branchStats = branchIds.map((bid) => {
      const bRows = list.filter((r) => r.branchId === bid);
      const bIssued = bRows.filter((r) => r.status === 'ISSUED');
      const bMeta = MOCK_BRANCHES.find((b) => b.id === bid);
      return {
        branchId: bid,
        branchName: bMeta?.name ?? `Chi nhánh #${bid}`,
        pendingCount: bRows.filter((r) => r.status === 'PENDING' || r.status === 'NEED_INFORMATION').length,
        failedCount: bRows.filter((r) => r.status === 'FAILED').length,
        issuedCount: bIssued.length,
        subtotalAmount: bIssued.reduce((s, r) => s + r.subtotalAmount, 0),
        taxAmount: bIssued.reduce((s, r) => s + r.taxAmount, 0),
        totalAmount: bIssued.reduce((s, r) => s + r.totalAmount, 0),
      };
    });

    const stats: InvoiceStatistics = {
      branchId: scopedBranch,
      totalRequests: list.length,
      pendingCount: byStatus.PENDING ?? 0,
      needInfoCount: byStatus.NEED_INFORMATION ?? 0,
      processingCount: byStatus.PROCESSING ?? 0,
      issuedRequestCount: byStatus.ISSUED ?? 0,
      failedCount: byStatus.FAILED ?? 0,
      rejectedCount: byStatus.REJECTED ?? 0,
      cancelledCount: byStatus.CANCELLED ?? 0,
      totalIssuedInvoices: issuedReqs.length,
      totalSubtotalAmount,
      totalTaxAmount,
      totalInvoiceAmount,
      requestsByStatus: byStatus,
      dailyStats,
      branchStats,
    };
    return ok(stats);
  })),

  http.get(url('/invoice-requests/by-payment/:paymentId'), guardedV1(({ request, params }) => {
    const pid = Number(params.paymentId);
    const payment = db.payments.find((p) => p.id === pid);
    const orders = payment ? ordersForPayment(payment) : [];
    const found = [...db.vatInvoiceRequests].reverse().find((r) => r.paymentId === pid);
    if (!found) return envelopeError(404, 'INVOICE_REQUEST_NOT_FOUND', 'Chưa có yêu cầu xuất hóa đơn');
    const acc = accountFromRequest(request);
    if (acc && ['Staff', 'Manager', 'Admin'].includes(acc.roleName)) {
      resolveScopedBranch(acc, found.branchId);
    } else if (!verifyCustomerOrGuest(request, payment, orders, found)) {
      return envelopeError(403, 'FORBIDDEN', 'Không có quyền xem yêu cầu này');
    }
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.get(url('/invoice-requests/by-order/:orderId'), guardedV1(({ request, params }) => {
    const oid = Number(params.orderId);
    const found = [...db.vatInvoiceRequests].reverse().find((r) => r.orderIds.includes(oid));
    if (!found) return envelopeError(404, 'INVOICE_REQUEST_NOT_FOUND', 'Chưa có yêu cầu xuất hóa đơn');
    const payment = db.payments.find((p) => p.id === found.paymentId);
    const orders = payment ? ordersForPayment(payment) : [];
    const acc = accountFromRequest(request);
    if (acc && ['Staff', 'Manager', 'Admin'].includes(acc.roleName)) {
      resolveScopedBranch(acc, found.branchId);
    } else if (!verifyCustomerOrGuest(request, payment, orders, found)) {
      return envelopeError(403, 'FORBIDDEN', 'Không có quyền xem yêu cầu này');
    }
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.get(url('/invoice-requests'), guardedV1(({ request }) => {
    const acc = accountFromRequest(request) ?? null;
    const q = new URL(request.url).searchParams;
    const reqBranch = q.get('branch_id') ? Number(q.get('branch_id')) : null;
    const scopedBranch = resolveScopedBranch(acc, reqBranch);
    const status = q.get('status');
    const taxCode = q.get('tax_code')?.toLowerCase();
    const company = q.get('company_name')?.toLowerCase();
    const txn = q.get('transaction_code')?.toLowerCase();
    const keyword = q.get('q')?.toLowerCase();
    const page = Math.max(1, Number(q.get('page') ?? 1));
    const size = Math.max(1, Number(q.get('size') ?? 20));

    const filtered = [...db.vatInvoiceRequests]
      .reverse()
      .filter((r) => {
        if (scopedBranch !== null && r.branchId !== scopedBranch) return false;
        if (status && r.status !== status) return false;
        if (taxCode && !r.taxCode.toLowerCase().includes(taxCode)) return false;
        if (company && !r.companyName.toLowerCase().includes(company)) return false;
        if (
          txn &&
          !String(r.paymentId).includes(txn) &&
          !r.requestCode.toLowerCase().includes(txn) &&
          !(r.paymentTransactionId ?? '').toLowerCase().includes(txn)
        ) {
          return false;
        }
        if (
          keyword &&
          !r.requestCode.toLowerCase().includes(keyword) &&
          !r.companyName.toLowerCase().includes(keyword) &&
          !r.taxCode.toLowerCase().includes(keyword) &&
          !String(r.paymentId).includes(keyword)
        ) {
          return false;
        }
        return true;
      });

    const slice = filtered.slice((page - 1) * size, page * size).map((r) => ({ ...r, guestAccessToken: undefined }));
    return ok(slice, {
      page,
      size,
      totalItems: filtered.length,
      totalPages: filtered.length ? Math.ceil(filtered.length / size) : 0,
    });
  })),

  http.get(url('/invoice-requests/:id'), guardedV1(({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const payment = db.payments.find((p) => p.id === found.paymentId);
    const orders = payment ? ordersForPayment(payment) : [];
    const acc = accountFromRequest(request);
    if (acc && ['Staff', 'Manager', 'Admin'].includes(acc.roleName)) {
      resolveScopedBranch(acc, found.branchId);
    } else if (!verifyCustomerOrGuest(request, payment, orders, found)) {
      return envelopeError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập yêu cầu này');
    }
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.put(url('/invoice-requests/:id/supplement'), guardedV1(async ({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const payment = db.payments.find((p) => p.id === found.paymentId);
    const orders = payment ? ordersForPayment(payment) : [];
    if (!verifyCustomerOrGuest(request, payment, orders, found)) {
      return envelopeError(403, 'FORBIDDEN', 'Bạn không có quyền cập nhật yêu cầu này');
    }
    assertTransition(found.status, 'PENDING');
    const body = (await readJson(request)) as Loose;
    const validated = validateForm(body);
    found.companyName = validated.companyName;
    found.taxCode = validated.taxCode;
    found.companyAddress = validated.companyAddress;
    found.buyerName = validated.buyerName;
    found.email = validated.email;
    found.phone = validated.phone;
    found.note = validated.note;
    found.status = 'PENDING';
    found.informationRequiredReason = null;
    found.version += 1;
    found.histories.push({
      id: found.histories.length + 1,
      invoiceRequestId: found.id,
      previousStatus: 'NEED_INFORMATION',
      newStatus: 'PENDING',
      action: 'CUSTOMER_SUPPLEMENTED',
      changedBy: accountFromRequest(request)?.id ?? 'QR_GUEST',
      changedByRole: 'CUSTOMER',
      reason: 'Khách hàng đã bổ sung thông tin hóa đơn VAT',
      createdAt: nowNaive(),
    });
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.post(url('/invoice-requests/:id/cancel'), guardedV1(async ({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const payment = db.payments.find((p) => p.id === found.paymentId);
    const orders = payment ? ordersForPayment(payment) : [];
    if (!verifyCustomerOrGuest(request, payment, orders, found)) {
      return envelopeError(403, 'FORBIDDEN', 'Bạn không có quyền hủy yêu cầu này');
    }
    assertTransition(found.status, 'CANCELLED');
    const prev = found.status;
    found.status = 'CANCELLED';
    found.version += 1;
    found.histories.push({
      id: found.histories.length + 1,
      invoiceRequestId: found.id,
      previousStatus: prev,
      newStatus: 'CANCELLED',
      action: 'CUSTOMER_CANCELLED',
      changedBy: accountFromRequest(request)?.id ?? 'QR_GUEST',
      changedByRole: 'CUSTOMER',
      reason: 'Khách hàng hủy yêu cầu xuất hóa đơn',
      createdAt: nowNaive(),
    });
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.post(url('/invoice-requests/:id/request-info'), guardedV1(async ({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const cashier = requireCashierOfBranch(request, found.branchId);
    const body = (await readJson(request)) as Loose;
    if (typeof body.version === 'number' && body.version !== found.version) {
      return envelopeError(409, 'VERSION_CONFLICT', 'Yêu cầu đã được cập nhật bởi thu ngân khác');
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) return envelopeError(400, 'REASON_REQUIRED', 'Bắt buộc nhập lý do yêu cầu bổ sung thông tin');
    assertTransition(found.status, 'NEED_INFORMATION');
    found.status = 'NEED_INFORMATION';
    found.informationRequiredReason = reason;
    found.acceptedBy = cashier.id;
    found.emailStatus = 'SENT';
    found.version += 1;
    found.histories.push({
      id: found.histories.length + 1,
      invoiceRequestId: found.id,
      previousStatus: 'PENDING',
      newStatus: 'NEED_INFORMATION',
      action: 'REQUEST_MORE_INFO',
      changedBy: cashier.id,
      changedByRole: 'CASHIER',
      reason,
      createdAt: nowNaive(),
    });
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.post(url('/invoice-requests/:id/reject'), guardedV1(async ({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const cashier = requireCashierOfBranch(request, found.branchId);
    const body = (await readJson(request)) as Loose;
    if (typeof body.version === 'number' && body.version !== found.version) {
      return envelopeError(409, 'VERSION_CONFLICT', 'Yêu cầu đã được cập nhật bởi thu ngân khác');
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) return envelopeError(400, 'REASON_REQUIRED', 'Bắt buộc nhập lý do từ chối');
    assertTransition(found.status, 'REJECTED');
    found.status = 'REJECTED';
    found.rejectionReason = reason;
    found.processedBy = cashier.id;
    found.processedAt = nowNaive();
    found.emailStatus = 'SENT';
    found.version += 1;
    found.histories.push({
      id: found.histories.length + 1,
      invoiceRequestId: found.id,
      previousStatus: 'PENDING',
      newStatus: 'REJECTED',
      action: 'REJECTED',
      changedBy: cashier.id,
      changedByRole: 'CASHIER',
      reason,
      createdAt: nowNaive(),
    });
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.post(url('/invoice-requests/:id/process'), guardedV1(async ({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const cashier = requireCashierOfBranch(request, found.branchId);
    if (found.status === 'ISSUED') return ok({ ...found, guestAccessToken: undefined });
    const body = ((await readJson(request).catch(() => ({}))) ?? {}) as Loose;
    if (typeof body.version === 'number' && body.version !== found.version) {
      return envelopeError(409, 'VERSION_CONFLICT', 'Yêu cầu đang được một thu ngân khác xử lý đồng thời');
    }
    assertTransition(found.status, 'PROCESSING');
    return ok({ ...executeMockIssue(found, cashier.id, false), guestAccessToken: undefined });
  })),

  http.post(url('/invoice-requests/:id/retry'), guardedV1(async ({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const cashier = requireCashierOfBranch(request, found.branchId);
    if (found.status === 'ISSUED') return ok({ ...found, guestAccessToken: undefined });
    const body = ((await readJson(request).catch(() => ({}))) ?? {}) as Loose;
    if (typeof body.version === 'number' && body.version !== found.version) {
      return envelopeError(409, 'VERSION_CONFLICT', 'Yêu cầu đang được một thu ngân khác xử lý đồng thời');
    }
    assertTransition(found.status, 'PROCESSING');
    if (typeof body.note === 'string' && body.note.trim()) {
      found.note = body.note.trim();
    }
    return ok({ ...executeMockIssue(found, cashier.id, true), guestAccessToken: undefined });
  })),

  http.post(url('/invoice-requests/:id/resend-email'), guardedV1(({ request, params }) => {
    const id = Number(params.id);
    const found = db.vatInvoiceRequests.find((r) => r.id === id);
    if (!found) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu xuất hóa đơn');
    const cashier = requireCashierOfBranch(request, found.branchId);
    if (found.status !== 'ISSUED') {
      return envelopeError(409, 'INVOICE_NOT_ISSUED', 'Chỉ gửi lại email khi hóa đơn đã phát hành');
    }
    found.emailStatus = 'SENT';
    found.emailSentAt = nowNaive();
    found.emailLastError = null;
    found.histories.push({
      id: found.histories.length + 1,
      invoiceRequestId: found.id,
      previousStatus: 'ISSUED',
      newStatus: 'ISSUED',
      action: 'EMAIL_RESENT',
      changedBy: cashier.id,
      changedByRole: 'CASHIER',
      reason: `Đã gửi lại email hóa đơn tới ${found.email}`,
      createdAt: nowNaive(),
    });
    return ok({ ...found, guestAccessToken: undefined });
  })),

  http.get(url('/invoices/:id/xml'), ({ params }) => {
    const id = Number(params.id);
    const rec = db.invoices.find((r) => r.invoice.id === id);
    if (!rec) return envelopeError(404, 'INVOICE_NOT_FOUND', 'Không tìm thấy hóa đơn');
    const xml = `<?xml version="1.0" encoding="UTF-8"?><HDonMoPhong khongCoGiaTriPhapLy="true"><SHDon>${rec.invoice.invoiceNumber ?? id}</SHDon><CanhBao>HÓA ĐƠN MÔ PHỎNG – KHÔNG CÓ GIÁ TRỊ PHÁP LÝ</CanhBao></HDonMoPhong>`;
    return new HttpResponse(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml',
        'Content-Disposition': `attachment; filename="invoice_${rec.invoice.invoiceNumber ?? id}.xml"`,
      },
    });
  }),

  http.get(url('/invoice-providers'), guardedV1(({ request }) => {
    const acc = accountFromRequest(request);
    if (!acc || acc.roleName !== 'Admin') {
      return envelopeError(403, 'FORBIDDEN', 'Chỉ Admin mới được quản lý cấu hình nhà cung cấp hóa đơn');
    }
    return ok(db.invoiceProviders);
  })),

  http.put(url('/invoice-providers/:providerCode'), guardedV1(async ({ request, params }) => {
    const acc = accountFromRequest(request);
    if (!acc || acc.roleName !== 'Admin') {
      return envelopeError(403, 'FORBIDDEN', 'Chỉ Admin mới được quản lý cấu hình nhà cung cấp hóa đơn');
    }
    const code = String(params.providerCode).toUpperCase();
    const target = db.invoiceProviders.find((p) => p.providerCode === code);
    if (!target) return envelopeError(404, 'NOT_FOUND', 'Không tìm thấy nhà cung cấp');
    const body = (await readJson(request)) as Loose;
    if (body.is_active_default && !target.credentialsConfigured) {
      return envelopeError(409, 'PROVIDER_CREDENTIALS_MISSING', 'Chưa cấu hình Environment Variables xác thực cho nhà cung cấp này');
    }
    if (typeof body.enabled === 'boolean') target.enabled = body.enabled;
    if (typeof body.seller_name === 'string' && body.seller_name.trim()) target.sellerName = body.seller_name.trim();
    if (typeof body.seller_tax_code === 'string' && body.seller_tax_code.trim()) target.sellerTaxCode = body.seller_tax_code.trim();
    if (typeof body.invoice_symbol === 'string' && body.invoice_symbol.trim()) target.invoiceSymbol = body.invoice_symbol.trim();
    if (typeof body.template_code === 'string' && body.template_code.trim()) target.templateCode = body.template_code.trim();
    if (typeof body.mock_mode === 'string') target.mockMode = body.mock_mode as InvoiceProviderConfigItem['mockMode'];
    if (body.is_active_default) {
      target.enabled = true;
      db.invoiceProviders.forEach((p) => { p.isActiveDefault = p.providerCode === code; });
    }
    target.updatedBy = acc.id;
    target.updatedAt = nowNaive();
    return ok(target);
  })),
];
