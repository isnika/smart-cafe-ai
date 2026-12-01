import { http as mswHttp, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, configureHttp } from './http';
import { createPayment, ensureIssuedInvoice, getInvoiceByOrder, getPaymentById, toPayResult } from './payment';

// Chạy với VITE_API_BASE_URL=http://localhost/api (vite.config.ts → test.env)
const U = (p: string) => `http://localhost/api${p}`;
const server = setupServer();
beforeAll(() => server.listen());
afterAll(() => server.close());
afterEach(() => server.resetHandlers());
beforeEach(() => configureHttp({ getToken: () => 'tok-1', onUnauthorized: undefined, refresh: undefined }));

const envelope = (data: unknown, status = 200) => HttpResponse.json({ success: true, data, meta: null, trace_id: 't-1' }, { status });
const errorEnvelope = (status: number, code: string, message: string) =>
  HttpResponse.json({ success: false, error: { code, message }, trace_id: 't-err' }, { status });

const wirePayment = {
  id: 9,
  branch_id: 1,
  payment_method: 'VNPay',
  amount: '85000.00',
  status: 'Pending',
  expires_at: '2026-11-05T10:15:00Z',
  created_at: '2026-11-05T10:00:00Z',
  updated_at: '2026-11-05T10:00:00Z',
  payment_url: 'https://pay.example/vnpay?x=1',
  allocations: [{ id: 3, order_id: 42, allocated_amount: '85000.00' }],
};

const input = {
  branchId: 1,
  paymentMethod: 'VNPay' as const,
  allocations: [{ orderId: 42, allocatedAmount: 85_000 }],
  returnUrl: 'http://localhost:5173/payment/42/return',
};

describe('createPayment (POST /payments)', () => {
  it('đúng path, body snake_case, Idempotency-Key + Bearer; map response phẳng', async () => {
    let seen: { method: string; path: string; headers: Headers; body: unknown } | null = null;
    server.use(
      mswHttp.post(U('/payments'), async ({ request }) => {
        seen = { method: request.method, path: new URL(request.url).pathname, headers: request.headers, body: await request.json() };
        return envelope(wirePayment, 201);
      }),
    );

    const r = await createPayment(input, { idempotencyKey: 'idem-1' });

    expect(seen).not.toBeNull();
    const s = seen as unknown as { method: string; path: string; headers: Headers; body: unknown };
    expect(s.method).toBe('POST');
    expect(s.path).toBe('/api/payments');
    expect(s.headers.get('Idempotency-Key')).toBe('idem-1');
    expect(s.headers.get('Authorization')).toBe('Bearer tok-1');
    expect(s.body).toEqual({
      order_id: 42,
      branch_id: 1,
      payment_method: 'VNPay',
      allocations: [{ order_id: 42, allocated_amount: 85000 }],
      return_url: 'http://localhost:5173/payment/42/return',
    });
    expect(r.redirectUrl).toBe('https://pay.example/vnpay?x=1'); // payment_url → redirectUrl
    expect(r.payment).toMatchObject({ id: 9, paymentMethod: 'VNPay', amount: 85_000, status: 'Pending', refundedAmount: 0 });
    expect(r.allocations).toEqual([expect.objectContaining({ paymentId: 9, orderId: 42, allocatedAmount: 85_000 })]);
  });

  it('lỗi 409 được ném dưới dạng ApiError (status/code/message/traceId)', async () => {
    server.use(mswHttp.post(U('/payments'), () => errorEnvelope(409, 'ORDER_ALREADY_PAID', 'Đơn đã thanh toán')));
    const e = await createPayment(input, { idempotencyKey: 'idem-2' }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 409, code: 'ORDER_ALREADY_PAID', message: 'Đơn đã thanh toán', traceId: 't-err' });
  });
});

describe('getPaymentById (GET /payments/{id})', () => {
  it('đúng path + Bearer; map response lồng {payment, allocations, payment_url}', async () => {
    let seen: { method: string; path: string; search: string; auth: string | null } | null = null;
    server.use(
      mswHttp.get(U('/payments/9'), ({ request }) => {
        const u = new URL(request.url);
        seen = { method: request.method, path: u.pathname, search: u.search, auth: request.headers.get('Authorization') };
        return envelope({
          payment: { ...wirePayment, status: 'Success', paid_at: '2026-11-05T10:02:00Z', payment_url: undefined, allocations: undefined },
          allocations: wirePayment.allocations,
        });
      }),
    );

    const r = await getPaymentById(9);

    expect(seen).toEqual({ method: 'GET', path: '/api/payments/9', search: '', auth: 'Bearer tok-1' });
    expect(r.payment).toMatchObject({ id: 9, status: 'Success' });
    expect(r.payment.paidAt).toBe('2026-11-05T10:02:00Z');
    expect(r.redirectUrl).toBeNull();
    expect(r.allocations).toHaveLength(1);
  });

  it('lỗi 404 được ném dưới dạng ApiError', async () => {
    server.use(mswHttp.get(U('/payments/404'), () => errorEnvelope(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch')));
    const e = await getPaymentById(404).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 404, code: 'PAYMENT_NOT_FOUND' });
  });
});

describe('toPayResult', () => {
  it('chịu được dữ liệu thiếu/lệch nhẹ: thiếu allocations → [], nhận redirectUrl, số dạng chuỗi', () => {
    const r = toPayResult({ id: '7', branchId: 1, method: 'Momo', totalAmount: '1000', status: 'Pending', redirectUrl: 'https://m/x' });
    expect(r.allocations).toEqual([]);
    expect(r.redirectUrl).toBe('https://m/x');
    expect(r.payment).toMatchObject({ id: 7, paymentMethod: 'Momo', amount: 1000 });
  });
});

describe('Invoices API (GET /invoices?order_id=, POST /invoices, POST /invoices/{id}/issue)', () => {
  const wireInvoice = {
    id: 15,
    order_id: 42,
    invoice_number: 'INV202611300015',
    symbol: '1C26TAA',
    template_code: '1/001',
    buyer_name: 'Khách lẻ',
    subtotal_amount: '78704',
    vat_rate: '8.00',
    vat_amount: '6296',
    total_amount: '85000',
    gross_amount: '95000',
    discount_amount: '10000',
    delivery_fee: '0',
    lookup_code: 'ABCD1234',
    pdf_url: '/api/v1/invoices/15/pdf',
    status: 'Issued',
    payment_id: 9,
    payment_method: 'VNPay',
    payment_status: 'Success',
    paid_at: '2026-11-30T09:00:00Z',
    issued_at: '2026-11-30T09:00:02Z',
    created_at: '2026-11-30T09:00:01Z',
    orders: [{ id: 42, order_code: 'SC000042' }],
    delivery_infos: [
      {
        order_id: 42,
        order_code: 'SC000042',
        fulfillment_type: 'Delivery',
        delivery_name: 'Nguyễn Người Nhận',
        delivery_phone: '0900000042',
        delivery_address: 'Tầng 99, đường Rất Dài',
        delivery_note: 'Gọi trước khi giao',
      },
    ],
    items: [
      { id: 1, invoice_id: 15, line_no: 1, description: 'Cà phê sữa đá (Size L)', unit: 'Món', quantity: '2', unit_price: '47500', amount: '95000', vat_rate: '8.00' },
    ],
  };

  it('getInvoiceByOrder gọi GET /invoices?order_id=... và map đủ trường đối chiếu', async () => {
    let seenUrl = '';
    server.use(
      mswHttp.get(U('/invoices'), ({ request }) => {
        seenUrl = request.url;
        return envelope([wireInvoice]);
      }),
    );

    const inv = await getInvoiceByOrder(42);
    expect(seenUrl).toBe('http://localhost/api/invoices?order_id=42');
    expect(inv).toMatchObject({
      id: 15,
      invoiceNumber: 'INV202611300015',
      buyerName: 'Khách lẻ',
      status: 'Issued',
      paymentId: 9,
      paymentMethod: 'VNPay',
      paymentStatus: 'Success',
      grossAmount: 95_000,
      discountAmount: 10_000,
      totalAmount: 85_000,
      orders: [{ id: 42, orderCode: 'SC000042' }],
    });
    expect(inv.deliveryInfos).toEqual([
      expect.objectContaining({
        orderId: 42,
        orderCode: 'SC000042',
        fulfillmentType: 'Delivery',
        deliveryName: 'Nguyễn Người Nhận',
        deliveryPhone: '0900000042',
        deliveryAddress: 'Tầng 99, đường Rất Dài',
        deliveryNote: 'Gọi trước khi giao',
      }),
    ]);
    expect(inv.items).toEqual([
      expect.objectContaining({ id: 1, invoiceId: 15, quantity: 2, unitPrice: 47_500, amount: 95_000 }),
    ]);
  });

  it('getInvoiceByOrder ném 404 INVOICE_NOT_FOUND khi danh sách rỗng', async () => {
    server.use(mswHttp.get(U('/invoices'), () => envelope([])));
    const err = await getInvoiceByOrder(42).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: 'INVOICE_NOT_FOUND' });
  });

  it('ensureIssuedInvoice chống tạo trùng: gặp 409 INVOICE_ALREADY_EXISTS thì tra theo đơn rồi issue nếu còn Requested', async () => {
    const calls: string[] = [];
    server.use(
      mswHttp.post(U('/invoices'), () => {
        calls.push('POST /invoices');
        return errorEnvelope(409, 'INVOICE_ALREADY_EXISTS', 'Đơn đã có hóa đơn');
      }),
      mswHttp.get(U('/invoices'), () => {
        calls.push('GET /invoices');
        return envelope([{ ...wireInvoice, status: 'Requested', invoice_number: null, lookup_code: null }]);
      }),
      mswHttp.post(U('/invoices/15/issue'), () => {
        calls.push('POST /invoices/15/issue');
        return envelope(wireInvoice);
      }),
    );

    const issued = await ensureIssuedInvoice(42);
    expect(calls).toEqual(['POST /invoices', 'GET /invoices', 'POST /invoices/15/issue']);
    expect(issued.status).toBe('Issued');
    expect(issued.invoiceNumber).toBe('INV202611300015');
  });
});
