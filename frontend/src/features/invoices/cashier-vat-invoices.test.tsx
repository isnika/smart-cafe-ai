// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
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

describe('Phase 4 QA — Giao diện Thu ngân Quản lý hóa đơn VAT & Giới hạn chi nhánh', () => {
  it('Hiển thị số lượng chờ xử lý, tìm kiếm theo MST, bắt buộc lý do từ chối, xác nhận qua hộp thoại phát hành, retry timeout & gửi lại email', async () => {
    await signIn('customer@smartcafe.vn');
    const orders = db.orders.filter((o) => o.userId === 'u-customer');
    orders[0]!.paymentStatus = 'Paid';
    orders[1]!.paymentStatus = 'Paid';

    // Yêu cầu 1: bình thường nhưng giả lập lỗi gửi email lần đầu để test Gửi lại email
    await invoiceRequestApi.submitInvoiceRequest({
      orderId: orders[0]!.id,
      companyName: 'CÔNG TY CỔ PHẦN ĐẠI DƯƠNG XANH',
      taxCode: '0315556667',
      companyAddress: '99 Hàm Nghi, Quận 1, TP. HCM',
      email: 'fail-email@daiduong.vn',
    });

    // Yêu cầu 2: giả lập nhà cung cấp timeout sau khi đã cấp số bên trong
    await invoiceRequestApi.submitInvoiceRequest({
      orderId: orders[1]!.id,
      companyName: 'CÔNG TY TNHH ÁNH SAO',
      taxCode: '0318887776',
      companyAddress: '12 Pasteur, Quận 1, TP. HCM',
      email: 'ketoan@anhsao.vn',
      note: '[SIM_TIMEOUT_ISSUED]',
    });

    await signIn('staff@smartcafe.vn');
    useAuthStore.setState({ roleNameRaw: 'ROLE_CASHIER' });
    renderApp('/staff/invoices');

    expect(await screen.findByText('2 chờ xử lý')).toBeTruthy();
    expect(screen.getByText('CÔNG TY CỔ PHẦN ĐẠI DƯƠNG XANH')).toBeTruthy();
    expect(screen.getByText('CÔNG TY TNHH ÁNH SAO')).toBeTruthy();

    // Lọc theo MST 0315556667
    fireEvent.change(screen.getByLabelText('Mã số thuế'), { target: { value: '0315556667' } });
    await waitFor(() => expect(screen.queryByText('CÔNG TY TNHH ÁNH SAO')).toBeNull());

    // Mở chi tiết yêu cầu 1 -> kiểm tra bắt buộc nhập lý do khi bấm Từ chối
    fireEvent.click(await screen.findByRole('button', { name: 'Chi tiết / Xử lý' }));
    expect(await screen.findByText(/Chi tiết yêu cầu VAT #IR-/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Từ chối yêu cầu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận từ chối' }));
    expect(await screen.findByText('Bắt buộc nhập lý do cụ thể.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy bỏ' }));

    // Bấm Xác nhận xuất hóa đơn VAT -> mở hộp thoại xác nhận -> Đồng ý phát hành
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xuất hóa đơn VAT' }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: 'Xác nhận phát hành hóa đơn điện tử VAT' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Đồng ý phát hành' }));

    // Hóa đơn ISSUED nhưng email FAILED -> bấm Gửi lại email hóa đơn -> SENT, số hóa đơn không đổi
    expect(await screen.findByRole('button', { name: 'Gửi lại email hóa đơn' })).toBeTruthy();
    const firstInvNum = db.vatInvoiceRequests[0]!.invoice!.invoiceNumber;
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lại email hóa đơn' }));
    await waitFor(() => expect(db.vatInvoiceRequests[0]!.emailStatus).toBe('SENT'));
    expect(db.vatInvoiceRequests[0]!.invoice!.invoiceNumber).toBe(firstInvNum);

    // Đóng modal, xóa lọc MST, xử lý yêu cầu 2 (TIMEOUT_ALREADY_ISSUED -> FAILED -> Đối soát & Thực hiện lại -> ISSUED không trùng)
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.change(screen.getByLabelText('Mã số thuế'), { target: { value: '0318887776' } });
    expect(await screen.findByText('CÔNG TY TNHH ÁNH SAO')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('CÔNG TY CỔ PHẦN ĐẠI DƯƠNG XANH')).toBeNull());

    fireEvent.click(await screen.findByRole('button', { name: 'Chi tiết / Xử lý' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận xuất hóa đơn VAT' }));
    const confirmDialog2 = await screen.findByRole('alertdialog', { name: 'Xác nhận phát hành hóa đơn điện tử VAT' });
    fireEvent.click(within(confirmDialog2).getByRole('button', { name: 'Đồng ý phát hành' }));

    expect(await screen.findByRole('button', { name: 'Đối soát & Thực hiện lại' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đối soát & Thực hiện lại' }));
    const retryDialog = await screen.findByRole('alertdialog', { name: 'Đối soát nhà cung cấp & Thực hiện lại' });
    fireEvent.click(within(retryDialog).getByRole('button', { name: 'Xác nhận đối soát & Phát hành lại' }));

    await waitFor(() => expect(db.vatInvoiceRequests[1]!.status).toBe('ISSUED'));
    expect(
      db.vatInvoiceRequests[1]!.histories.some((h) => h.action === 'RECONCILED_AND_ISSUED'),
    ).toBe(true);
  });

  it('Giới hạn quyền theo chi nhánh: Thu ngân chi nhánh 1 bị chặn 403 khi truy cập hoặc xử lý yêu cầu của chi nhánh 2', async () => {
    db.vatInvoiceRequests.push({
      id: 99,
      requestCode: 'IR-20261130-0099',
      paymentId: 999,
      paymentTransactionId: 'TXN-BR2',
      paymentMethod: 'Cash',
      paymentStatus: 'Success',
      paidAt: '2026-11-30T09:00:00',
      branchId: 2,
      branchName: 'Chi nhánh #2',
      tableSessionId: null,
      orderIds: [999],
      orderCodes: ['SC-BR2-999'],
      customerId: 'u-customer',
      companyName: 'CÔNG TY CHI NHÁNH 2',
      taxCode: '0312223334',
      companyAddress: 'Landmark 81, Bình Thạnh',
      buyerName: null,
      email: 'br2@company.vn',
      phone: null,
      note: null,
      subtotalAmount: 100000,
      taxAmount: 8000,
      totalAmount: 108000,
      items: [],
      status: 'PENDING',
      rejectionReason: null,
      informationRequiredReason: null,
      failureReason: null,
      emailStatus: 'NOT_SENT',
      emailSentAt: null,
      emailLastError: null,
      requestedAt: '2026-11-30T09:05:00',
      acceptedBy: null,
      processedBy: null,
      processedAt: null,
      createdAt: '2026-11-30T09:05:00',
      updatedAt: '2026-11-30T09:05:00',
      version: 0,
      invoice: null,
      histories: [],
    });

    await signIn('staff@smartcafe.vn'); // Thu ngân thuộc chi nhánh 1
    const list = await invoiceRequestApi.searchInvoiceRequests();
    expect(list.items.some((r) => r.branchId === 2)).toBe(false);

    const viewErr = await invoiceRequestApi.getInvoiceRequestById(99).catch((e: unknown) => e);
    expect(isApiError(viewErr) && [viewErr.status, viewErr.code]).toEqual([403, 'FORBIDDEN_BRANCH']);

    const issueErr = await invoiceRequestApi.processInvoiceRequest(99).catch((e: unknown) => e);
    expect(isApiError(issueErr) && [issueErr.status, issueErr.code]).toEqual([403, 'FORBIDDEN_BRANCH']);
  });
});
