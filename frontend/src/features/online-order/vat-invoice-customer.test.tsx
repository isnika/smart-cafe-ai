// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/features/auth/store';
import { db } from '@/mocks/db';
import { handlers } from '@/mocks/handlers';
import { resetAuthMock } from '@/mocks/handlers/identity';
import { seedDemoOrders } from '@/mocks/seed';
import { configureHttp, invoiceRequestApi, isApiError } from '@/shared/api';
import { resetWorld } from '@/test/helpers';
import { polyfillDialog, renderApp } from '@/test/renderApp';

const server = setupServer(...handlers);

beforeAll(() => {
  server.listen();
  polyfillDialog();
});
afterAll(() => server.close());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
beforeEach(() => {
  resetWorld();
  resetAuthMock();
  seedDemoOrders();
  configureHttp({ getToken: () => useAuthStore.getState().accessToken, onUnauthorized: undefined });
});

const signIn = (email: string) => useAuthStore.getState().login({ identifier: email, password: '123456' });

describe('Phase 3 QA — Luồng Customer & Khách QR Yêu cầu xuất hóa đơn VAT', () => {
  it('Validate form chặt chẽ, gửi yêu cầu -> PENDING, bổ sung khi NEED_INFORMATION, hủy yêu cầu và tải PDF/XML khi ISSUED', async () => {
    await signIn('customer@smartcafe.vn');
    const paidOrder = db.orders.find((o) => o.userId === 'u-customer' && o.orderSource === 'Online')!;
    paidOrder.status = 'Completed';
    paidOrder.paymentStatus = 'Paid';

    const view = renderApp(`/orders/${paidOrder.id}#invoice`);
    expect(await screen.findByText(`#${paidOrder.orderCode}`)).toBeTruthy();

    // Mở form và kiểm tra validate đầu vào
    fireEvent.click(await screen.findByRole('button', { name: 'Yêu cầu xuất hóa đơn VAT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu xuất hóa đơn VAT' }));
    expect(await screen.findByText('Vui lòng nhập tên doanh nghiệp.')).toBeTruthy();
    expect(screen.getByText('Vui lòng nhập mã số thuế.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Tên doanh nghiệp *'), { target: { value: 'CÔNG TY CP MINH KHUÊ' } });
    fireEvent.change(screen.getByLabelText('Mã số thuế *'), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText('Địa chỉ đăng ký kinh doanh *'), { target: { value: '88 Đồng Khởi, Q1' } });
    fireEvent.change(screen.getByLabelText('Email nhận hóa đơn *'), { target: { value: 'ketoan@minhkhue.vn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu xuất hóa đơn VAT' }));
    expect(await screen.findByText(/Mã số thuế gồm 10 chữ số/)).toBeTruthy();

    // Nhập MST hợp lệ -> gửi thành công -> PENDING
    fireEvent.change(screen.getByLabelText('Mã số thuế *'), { target: { value: '0319876543' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu xuất hóa đơn VAT' }));

    expect(await screen.findByText(/Yêu cầu #IR-/)).toBeTruthy();
    expect(screen.getAllByText('Chờ thu ngân xử lý').length).toBeGreaterThan(0);

    // Unmount tạm trang khách để thu ngân gọi API chuyển sang NEED_INFORMATION, rồi mở lại trang khách
    view.unmount();
    cleanup();
    await signIn('staff@smartcafe.vn');
    const reqId = db.vatInvoiceRequests[0]!.id;
    await invoiceRequestApi.requestAdditionalInformation(reqId, { reason: 'Thiếu số tầng trên địa chỉ ĐKKD' });

    await signIn('customer@smartcafe.vn');
    const view2 = renderApp(`/orders/${paidOrder.id}#invoice`);
    expect(await screen.findByText('Thiếu số tầng trên địa chỉ ĐKKD')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Địa chỉ đăng ký kinh doanh *'), {
      target: { value: 'Tầng 5, 88 Đồng Khởi, Quận 1, TP. HCM' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lại thông tin bổ sung' }));
    await waitFor(() => expect(db.vatInvoiceRequests[0]!.status).toBe('PENDING'));

    // Thu ngân phát hành -> khách thấy số hóa đơn mô phỏng + nút Tải PDF & Tải XML
    view2.unmount();
    cleanup();
    await signIn('staff@smartcafe.vn');
    await invoiceRequestApi.processInvoiceRequest(reqId);

    await signIn('customer@smartcafe.vn');
    renderApp(`/orders/${paidOrder.id}#invoice`);
    expect(await screen.findByText(/HÓA ĐƠN MÔ PHỎNG – KHÔNG CÓ GIÁ TRỊ PHÁP LÝ/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tải hóa đơn PDF' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tải hóa đơn XML' })).toBeTruthy();
  });

  it('Khách đặt món QR không có tài khoản: chặn nếu chỉ biết paymentId, cho phép với X-Table-Session-Code & X-Invoice-Access-Token và hủy được khi PENDING', async () => {
    db.sessions.push({
      id: 500,
      tableId: 1,
      sessionCode: 'SESS-QR-SECRET-500',
      customerId: null,
      status: 'Active',
      openedAt: '2026-11-30T10:00:00',
      expiresAt: '2026-11-30T14:00:00',
      closedAt: null,
    });

    const qrOrder = db.orders.find((o) => o.fulfillmentType === 'Dine_In')!;
    Object.assign(qrOrder, {
      userId: null,
      tableSessionId: 500,
      paymentStatus: 'Paid',
      status: 'Confirmed',
    });

    const payId = ++db.seq.payment;
    db.payments.push({
      id: payId,
      branchId: 1,
      cashierShiftId: null,
      idempotencyKey: 'qr-pay-1',
      paymentMethod: 'VNPay',
      amount: qrOrder.finalAmount,
      refundedAmount: 0,
      cashReceived: null,
      changeAmount: null,
      collectedBy: null,
      transactionId: 'TXN-QR-500',
      status: 'Success',
      expiresAt: null,
      paidAt: '2026-11-30T10:05:00',
      createdBy: null,
      createdAt: '2026-11-30T10:05:00',
      updatedAt: '2026-11-30T10:05:00',
    });
    db.allocations.push({
      id: ++db.seq.allocation,
      paymentId: payId,
      orderId: qrOrder.id,
      allocatedAmount: qrOrder.finalAmount,
      createdAt: '2026-11-30T10:05:00',
    });

    // Không tài khoản, không X-Table-Session-Code -> 401 UNAUTHORIZED
    const unauthErr = await invoiceRequestApi.previewInvoiceRequest({ paymentId: payId }).catch((e: unknown) => e);
    expect(isApiError(unauthErr) && unauthErr.status).toBe(401);

    // Có X-Table-Session-Code hợp lệ -> gửi yêu cầu thành công và lưu guestAccessToken
    const submitted = await invoiceRequestApi.submitInvoiceRequest(
      {
        paymentId: payId,
        companyName: 'CÔNG TY TNHH KHÁCH QR',
        taxCode: '0311122233',
        companyAddress: '10 Nguyễn Huệ, Q1, TP. HCM',
        email: 'qrguest@company.vn',
      },
      { sessionCode: 'SESS-QR-SECRET-500' },
    );
    expect(submitted.status).toBe('PENDING');

    // Tra cứu lại không cần sessionCode nhờ X-Invoice-Access-Token đã tự lưu trong localStorage
    const tracked = await invoiceRequestApi.getInvoiceRequestByPayment(payId);
    expect(tracked.requestCode).toBe(submitted.requestCode);

    // Khách QR hủy yêu cầu khi chưa xử lý -> CANCELLED
    const cancelled = await invoiceRequestApi.cancelInvoiceRequest(submitted.id, 'Đổi thông tin công ty', {
      paymentId: payId,
    });
    expect(cancelled.status).toBe('CANCELLED');
  });
});
