// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/features/auth/store';
import { db, nowNaive } from '@/mocks/db';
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

const signIn = (email: string) =>
  useAuthStore.getState().login({ identifier: email, password: '123456' });

function seedMultiBranchRequests() {
  // Tạo 1 giao dịch & yêu cầu FAILED thuộc Chi nhánh #2 để kiểm thử cô lập chi nhánh và Admin theo dõi lỗi
  const pBranch2 = {
    id: ++db.seq.payment,
    branchId: 2,
    cashierShiftId: null,
    idempotencyKey: 'idem-b2-vat',
    paymentMethod: 'Momo' as const,
    amount: 216000,
    refundedAmount: 0,
    cashReceived: null,
    changeAmount: null,
    collectedBy: null,
    transactionId: 'TXN-BRANCH2-001',
    status: 'Success' as const,
    expiresAt: null,
    paidAt: nowNaive(),
    createdBy: 'u-customer2',
    createdAt: nowNaive(),
    updatedAt: nowNaive(),
  };
  db.payments.push(pBranch2);

  const reqBranch2Id = db.vatInvoiceRequests.length + 100;
  db.vatInvoiceRequests.push({
    id: reqBranch2Id,
    requestCode: `IR-20261130-B2-${reqBranch2Id}`,
    paymentId: pBranch2.id,
    paymentTransactionId: pBranch2.transactionId,
    paymentMethod: 'Momo',
    paymentStatus: 'Success',
    paidAt: pBranch2.paidAt,
    branchId: 2,
    branchName: 'Smart Café Quận 3',
    tableSessionId: null,
    orderIds: [],
    orderCodes: ['SC-B2-001'],
    customerId: 'u-customer2',
    companyName: 'CÔNG TY CỔ PHẦN CHI NHÁNH QUẬN 3',
    taxCode: '0319998887',
    companyAddress: '45 Võ Văn Tần, Quận 3, TP. HCM',
    buyerName: 'Trần Quận Ba',
    email: 'ketoan@quan3corp.vn',
    phone: '0909888777',
    note: '[SIM_FAIL]',
    subtotalAmount: 200000,
    taxAmount: 16000,
    totalAmount: 216000,
    items: [
      {
        lineNo: 1,
        orderId: null,
        orderCode: 'SC-B2-001',
        productId: 1,
        description: 'Combo Cà phê doanh nghiệp Q3',
        unit: 'Phần',
        quantity: 2,
        unitPrice: 100000,
        subtotalAmount: 200000,
        vatRate: 8,
        vatAmount: 16000,
        totalAmount: 216000,
      },
    ],
    status: 'FAILED',
    rejectionReason: null,
    informationRequiredReason: null,
    failureReason: 'Nhà cung cấp hóa đơn từ chối chữ ký số (chi nhánh 2)',
    emailStatus: 'NOT_SENT',
    emailSentAt: null,
    emailLastError: null,
    requestedAt: nowNaive(),
    acceptedBy: 'u-staff-b2',
    processedBy: 'u-staff-b2',
    processedAt: nowNaive(),
    createdAt: nowNaive(),
    updatedAt: nowNaive(),
    version: 2,
    invoice: null,
    histories: [
      {
        id: 1,
        invoiceRequestId: reqBranch2Id,
        previousStatus: 'PROCESSING',
        newStatus: 'FAILED',
        action: 'FAIL',
        changedBy: 'u-staff-b2',
        changedByRole: 'CASHIER',
        reason: 'Nhà cung cấp hóa đơn từ chối chữ ký số (chi nhánh 2)',
        createdAt: nowNaive(),
      },
    ],
  });
  return { reqBranch2Id };
}

describe('Phase 6 QA — Quản lý chi nhánh (Manager) & Quản trị viên (Admin) Hóa đơn VAT', () => {
  it('Manager chỉ xem dữ liệu Chi nhánh #1, theo dõi tiến độ thu ngân, xem thống kê & hóa đơn đã phát hành, bị chặn chi nhánh #2 và không được phát hành trực tiếp', async () => {
    // Khách đặt đơn tại Chi nhánh #1 -> Thu ngân Chi nhánh #1 phát hành thành công
    await signIn('customer@smartcafe.vn');
    const orderB1 = db.orders.find((o) => o.userId === 'u-customer')!;
    orderB1.paymentStatus = 'Paid';

    const createdB1 = await invoiceRequestApi.submitInvoiceRequest({
      orderId: orderB1.id,
      companyName: 'CÔNG TY TNHH THƯƠNG MẠI QUẬN 1',
      taxCode: '0311112223',
      companyAddress: '10 Đồng Khởi, Quận 1, TP. HCM',
      email: 'ketoan@quan1.vn',
    });

    await signIn('staff@smartcafe.vn');
    await invoiceRequestApi.processInvoiceRequest(createdB1.id, { version: createdB1.version });

    const { reqBranch2Id } = seedMultiBranchRequests();

    // Đăng nhập Manager Chi nhánh #1
    await signIn('manager@smartcafe.vn');
    renderApp('/manager/invoices');

    expect(await screen.findByText('Quản lý hóa đơn VAT chi nhánh')).toBeTruthy();
    expect(await screen.findByText('CÔNG TY TNHH THƯƠNG MẠI QUẬN 1')).toBeTruthy();
    // Cô lập dữ liệu: KHÔNG nhìn thấy dữ liệu Chi nhánh #2
    expect(screen.queryByText('CÔNG TY CỔ PHẦN CHI NHÁNH QUẬN 3')).toBeNull();
    // Theo dõi tiến độ thu ngân xử lý (u-staff)
    expect(screen.getAllByText('u-staff').length).toBeGreaterThan(0);

    // Mở modal chi tiết -> Chế độ 'viewer' chỉ xem & tải, KHÔNG có nút phát hành/từ chối/bổ sung
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
    expect(await screen.findByText(/Chi tiết yêu cầu VAT #IR-/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xác nhận xuất hóa đơn VAT' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Từ chối yêu cầu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yêu cầu bổ sung TT' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tải PDF' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));

    // Chuyển sang tab Hóa đơn đã phát hành -> thấy hóa đơn của Quận 1
    fireEvent.click(screen.getByRole('tab', { name: /Hóa đơn đã phát hành/i }));
    expect(await screen.findByText('CÔNG TY TNHH THƯƠNG MẠI QUẬN 1')).toBeTruthy();

    // Chuyển sang tab Thống kê hóa đơn -> hiển thị bảng theo ngày
    fireEvent.click(screen.getByRole('tab', { name: /Thống kê hóa đơn/i }));
    expect(await screen.findByText('Thống kê số lượng & giá trị hóa đơn theo ngày')).toBeTruthy();

    // Kiểm tra bảo mật Backend/API đối với Manager:
    // 1) Cố tình truy vấn branch_id=2 -> 403 FORBIDDEN_BRANCH
    await expect(invoiceRequestApi.searchInvoiceRequests({ branchId: 2 })).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 403,
    );
    await expect(invoiceRequestApi.getInvoiceRequestById(reqBranch2Id)).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 403,
    );
    await expect(invoiceRequestApi.searchIssuedInvoices({ branchId: 2 })).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 403,
    );
    // 2) Cố tình gọi process phát hành trực tiếp hoặc đọc cấu hình NCC -> 403 FORBIDDEN
    await expect(invoiceRequestApi.processInvoiceRequest(createdB1.id)).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 403,
    );
    await expect(invoiceRequestApi.listInvoiceProviders()).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 403,
    );
  });

  it('Admin giám sát toàn hệ thống, lọc theo chi nhánh, theo dõi lỗi phát hành, xem thống kê đa chi nhánh và quản lý cấu hình Nhà cung cấp HĐĐT nhưng không phát hành thay thu ngân', async () => {
    await signIn('customer@smartcafe.vn');
    const orderB1 = db.orders.find((o) => o.userId === 'u-customer')!;
    orderB1.paymentStatus = 'Paid';

    const reqB1 = await invoiceRequestApi.submitInvoiceRequest({
      orderId: orderB1.id,
      companyName: 'CÔNG TY TNHH ĐẦU TƯ SÀI GÒN',
      taxCode: '0314445556',
      companyAddress: '88 Nguyễn Huệ, Quận 1, TP. HCM',
      email: 'tax@saigoninvest.vn',
    });

    seedMultiBranchRequests();

    await signIn('admin@smartcafe.vn');
    renderApp('/admin/invoices');

    expect(await screen.findByText('Quản lý hóa đơn VAT toàn hệ thống')).toBeTruthy();
    // Admin thấy cả Chi nhánh 1 lẫn Chi nhánh 2
    expect(await screen.findByText('CÔNG TY TNHH ĐẦU TƯ SÀI GÒN')).toBeTruthy();
    expect(await screen.findByText('CÔNG TY CỔ PHẦN CHI NHÁNH QUẬN 3')).toBeTruthy();

    // Lọc riêng Chi nhánh #2
    await screen.findByRole('option', { name: /Smart Café Quận 3/i });
    fireEvent.change(screen.getByLabelText('Lọc chi nhánh'), { target: { value: '2' } });
    await waitFor(() => expect(screen.queryByText('CÔNG TY TNHH ĐẦU TƯ SÀI GÒN')).toBeNull());
    expect(await screen.findByText('CÔNG TY CỔ PHẦN CHI NHÁNH QUẬN 3')).toBeTruthy();

    // Đưa về Tất cả chi nhánh & mở tab Theo dõi phát hành thất bại
    fireEvent.change(screen.getByLabelText('Lọc chi nhánh'), { target: { value: 'all' } });
    fireEvent.click(screen.getByRole('tab', { name: /Theo dõi phát hành thất bại/i }));
    await waitFor(() => expect(screen.queryByText('CÔNG TY TNHH ĐẦU TƯ SÀI GÒN')).toBeNull());
    expect(await screen.findByText('CÔNG TY CỔ PHẦN CHI NHÁNH QUẬN 3')).toBeTruthy();

    // Tab Thống kê chi nhánh & thời gian
    fireEvent.click(screen.getByRole('tab', { name: /Thống kê chi nhánh & thời gian/i }));
    expect(await screen.findByText('Thống kê hóa đơn VAT theo Chi nhánh')).toBeTruthy();
    expect(screen.getByRole('cell', { name: /Smart Café Quận 3/ })).toBeTruthy();

    // Tab Cấu hình Nhà cung cấp HĐĐT
    fireEvent.click(screen.getByRole('tab', { name: /Cấu hình Nhà cung cấp HĐĐT/i }));
    expect(await screen.findByText(/Quy tắc bảo mật tích hợp HĐĐT/)).toBeTruthy();
    expect(await screen.findByText('MISA meInvoice')).toBeTruthy();
    expect(screen.getByText('Viettel S-Invoice')).toBeTruthy();
    expect(screen.getByText('VNPT Invoice')).toBeTruthy();

    // Cập nhật ký hiệu hóa đơn của MOCK provider
    const symbolInputs = screen.getAllByLabelText('Ký hiệu hóa đơn (Symbol)');
    fireEvent.change(symbolInputs[0]!, { target: { value: '1C26NEW' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình MOCK' }));
    await waitFor(() => {
      const mockCfg = db.invoiceProviders.find((p) => p.providerCode === 'MOCK');
      expect(mockCfg?.invoiceSymbol).toBe('1C26NEW');
    });

    // NCC chưa cấu hình Env Credentials không được kích hoạt mặc định
    await expect(
      invoiceRequestApi.updateInvoiceProvider('MISA_MEINVOICE', { isActiveDefault: true }),
    ).rejects.toSatisfy((err: unknown) => isApiError(err) && err.status === 409);

    // Admin KHÔNG được trực tiếp phát hành hóa đơn thay cho thu ngân
    await expect(invoiceRequestApi.processInvoiceRequest(reqB1.id)).rejects.toSatisfy(
      (err: unknown) => isApiError(err) && err.status === 403,
    );
  });
});
