// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '@/features/auth/store';
import { handlers } from '@/mocks/handlers';
import { MOCK_PASSWORD, resetAuthMock } from '@/mocks/handlers/identity';
import { configureHttp, identityApi } from '@/shared/api';
import { http } from '@/shared/api/http';
import { storeApi } from '@/shared/api';
import { resetWorld } from '@/test/helpers';
import { polyfillDialog, renderApp } from '@/test/renderApp';

const server = setupServer(...handlers);
beforeAll(() => {
  polyfillDialog();
  server.listen();
  configureHttp({ getToken: () => useAuthStore.getState().accessToken });
});
afterAll(() => server.close());
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
beforeEach(async () => {
  resetWorld();
  resetAuthMock();
  const session = await identityApi.login({ identifier: 'manager@smartcafe.vn', password: MOCK_PASSWORD });
  useAuthStore.getState().applySession(session);
});

describe('ManagerLeavePage mock', () => {
  it('loads seeded pending request and updates it after approval', async () => {
    renderApp('/manager/leave-requests');
    expect(await screen.findByText('Nhân Viên')).toBeTruthy();
    const leaveLink = (await screen.findAllByRole('link', { name: /Duyệt nghỉ phép/ }))[0]!;
    expect(leaveLink.textContent).toContain('1');
    expect(leaveLink.querySelector('.bg-red-600')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
    expect(screen.getByText('Việc gia đình')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }));
    await screen.findByText(/Nhân viên có 1 ca trong thời gian xin nghỉ/);
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận duyệt' }));
    await waitFor(() => expect(screen.getByText('Không có yêu cầu phù hợp')).toBeTruthy());
  });

  it('shows the shift when a manager assigns it and the employee requests leave on that day', async () => {
    await http.post('/schedules', { staffId: 1, shiftId: 1, workDate: '2099-03-15' }, { snake: true });
    const employee = await identityApi.login({ identifier: 'staff@smartcafe.vn', password: MOCK_PASSWORD });
    useAuthStore.getState().applySession(employee);
    await storeApi.createLeaveRequest({ leaveType: 'Sick', startDate: '2099-03-15', endDate: '2099-03-15', reason: 'Khám sức khỏe' });
    const manager = await identityApi.login({ identifier: 'manager@smartcafe.vn', password: MOCK_PASSWORD });
    useAuthStore.getState().applySession(manager);
    renderApp('/manager/leave-requests');
    fireEvent.change(await screen.findByLabelText('Lọc loại nghỉ'), { target: { value: 'Sick' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết' }));
    expect(await screen.findByText(/Nhân viên có 1 ca trong thời gian xin nghỉ/)).toBeTruthy();
    expect(screen.getByText(/Ca sáng/)).toBeTruthy();
    expect(screen.getByText('Khám sức khỏe')).toBeTruthy();
    expect(screen.queryByText(/ROLE_/)).toBeNull();
  });

  it('requires a reason before a rejection can be submitted', async () => {
    renderApp('/manager/leave-requests');
    fireEvent.click(await screen.findByRole('button', { name: 'Xem chi tiết' }));
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    const submit = screen.getByRole('button', { name: 'Xác nhận từ chối' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Lý do từ chối'), { target: { value: 'Cần bố trí đủ nhân sự' } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText('Không có yêu cầu phù hợp')).toBeTruthy());
  });
});
