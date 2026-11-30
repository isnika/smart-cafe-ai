// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/features/auth/store';
import { handlers } from '@/mocks/handlers';
import { MOCK_PASSWORD, resetAuthMock } from '@/mocks/handlers/identity';
import { seedDemoOrders } from '@/mocks/seed';
import { url } from '@/mocks/utils';
import { configureHttp, identityApi } from '@/shared/api';
import { formatVnd } from '@/shared/lib';
import { resetWorld } from '@/test/helpers';
import { polyfillDialog, renderApp } from '@/test/renderApp';

const server = setupServer(...handlers);
const initialRuntimeConfig = window.__SMART_CAFE_CONFIG__;
const sampleSummary = {
  total_orders: 12,
  completed_orders: 4,
  total_revenue: 400_000,
  by_status: [
    { status: 'Pending', count: 5 },
    { status: 'Completed', count: 4 },
    { status: 'Cancelled', count: 2 },
    { status: 'Rejected', count: 1 },
  ],
  by_source: [
    { order_source: 'QR', count: 6 },
    { order_source: 'POS', count: 3 },
    { order_source: 'Online', count: 3 },
  ],
  by_fulfillment: [
    { fulfillment_type: 'Dine_In', count: 6 },
    { fulfillment_type: 'Pickup', count: 3 },
    { fulfillment_type: 'Delivery', count: 3 },
  ],
};
const summaryResponse = (data = sampleSummary) => HttpResponse.json({ success: true, data, meta: null });
const kpi = (label: string) => screen.getByRole('group', { name: label });
const stockCard = () => screen.getByRole('heading', { name: 'Cảnh báo kho' }).parentElement as HTMLElement;

beforeAll(() => {
  window.__SMART_CAFE_CONFIG__ = { ...window.__SMART_CAFE_CONFIG__, useMock: true };
  server.listen();
  polyfillDialog();
  configureHttp({ getToken: () => useAuthStore.getState().accessToken });
});
afterAll(() => {
  server.close();
  window.__SMART_CAFE_CONFIG__ = initialRuntimeConfig;
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.useRealTimers();
});
beforeEach(async () => {
  window.__SMART_CAFE_CONFIG__ = { ...window.__SMART_CAFE_CONFIG__, useMock: true };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 30, 12, 0, 0));
  resetWorld();
  seedDemoOrders();
  resetAuthMock();
  const session = await identityApi.login({ identifier: 'manager@smartcafe.vn', password: MOCK_PASSWORD });
  useAuthStore.getState().applySession(session);
});

describe('/manager', () => {
  it('dùng cùng khoảng ngày cho KPI và cơ cấu đơn, mặc định từ đầu tháng đến hôm nay', async () => {
    const requestUrls: URL[] = [];
    server.use(http.get(url('/orders/summary'), ({ request }) => {
      requestUrls.push(new URL(request.url));
      return summaryResponse();
    }));
    renderApp('/manager');

    expect(await screen.findByRole('heading', { name: 'Tổng quan đơn hàng' })).toBeTruthy();
    const from = screen.getByLabelText('Từ ngày') as HTMLInputElement;
    const to = screen.getByLabelText('Đến ngày') as HTMLInputElement;
    const fromCalendar = document.querySelector<HTMLInputElement>('input[aria-label="Lịch Từ ngày"]')!;
    const toCalendar = document.querySelector<HTMLInputElement>('input[aria-label="Lịch Đến ngày"]')!;
    expect(from.value).toBe('01/10/2026');
    expect(to.value).toBe('30/10/2026');
    expect(fromCalendar.max).toBe('2026-10-30');
    expect(toCalendar.max).toBe('2026-10-30');
    expect(toCalendar.min).toBe('2026-10-01');
    fireEvent.change(to, { target: { value: '31/10/2026' } });
    fireEvent.blur(to);
    expect(to.value).toBe('30/10/2026');
    await waitFor(() => expect(requestUrls).toHaveLength(1));
    expect(within(kpi('Tổng đơn')).getByText('12')).toBeTruthy();
    expect(within(kpi('Đơn hoàn thành')).getByText('4')).toBeTruthy();
    expect(within(kpi('Doanh thu hoàn thành')).getByText(formatVnd(400_000))).toBeTruthy();
    expect(within(kpi('Giá trị TB/đơn')).getByText(formatVnd(100_000))).toBeTruthy();
    expect(within(kpi('Tỉ lệ huỷ/từ chối')).getByText('25%')).toBeTruthy();

    const statusRegion = screen.getByRole('region', { name: 'Phân bổ trạng thái đơn' });
    expect(within(statusRegion).getByText('Đã huỷ')).toBeTruthy();
    expect(within(statusRegion).getByText('Đã từ chối')).toBeTruthy();
    for (const label of ['Tại bàn', 'Mang đi', 'Giao hàng', 'QR', 'POS', 'Online']) {
      expect(screen.getByText(label)).toBeTruthy();
    }

    await waitFor(() => {
      expect(requestUrls[0]?.searchParams.get('branch_id')).toBe('1');
      expect(requestUrls[0]?.searchParams.get('from')).toBe('2026-10-01');
      expect(requestUrls[0]?.searchParams.get('to')).toBe('2026-10-30');
    });
    fireEvent.change(to, { target: { value: '29/10/2026' } });
    expect(to.value).toBe('29/10/2026');
    await waitFor(() => expect(requestUrls.some((request) => request.searchParams.get('to') === '2026-10-29')).toBe(true));
  });

  it('thống kê lỗi có thể thử lại mà không ảnh hưởng cảnh báo kho', async () => {
    let fail = true;
    server.use(http.get(url('/orders/summary'), () => (
      fail ? HttpResponse.json({ message: 'Máy chủ bận', code: 'SERVER_BUSY' }, { status: 503 }) : summaryResponse()
    )));
    renderApp('/manager');

    const retry = await screen.findByRole('button', { name: 'Thử lại' });
    expect(screen.getByText('Không tải được thống kê đơn hàng')).toBeTruthy();
    expect(await within(stockCard()).findByText('Trân châu đen')).toBeTruthy();

    fail = false;
    fireEvent.click(retry);
    expect(within(await screen.findByRole('group', { name: 'Tổng đơn' })).getByText('12')).toBeTruthy();
  });

  it('không có đơn trong khoảng chọn vẫn hiển thị KPI bằng 0', async () => {
    server.use(http.get(url('/orders/summary'), () => summaryResponse({
      total_orders: 0,
      completed_orders: 0,
      total_revenue: 0,
      by_status: [],
      by_source: [],
      by_fulfillment: [],
    })));
    renderApp('/manager');

    expect(within(await screen.findByRole('group', { name: 'Tổng đơn' })).getByText('0')).toBeTruthy();
    expect(within(kpi('Đơn hoàn thành')).getByText('0')).toBeTruthy();
    expect(within(kpi('Doanh thu hoàn thành')).getByText(formatVnd(0))).toBeTruthy();
    expect(within(kpi('Giá trị TB/đơn')).getByText(formatVnd(0))).toBeTruthy();
    expect(within(kpi('Tỉ lệ huỷ/từ chối')).getByText('0%')).toBeTruthy();
    expect(screen.getByText('Chưa có đơn trong khoảng thời gian này')).toBeTruthy();
  });

  it('card cảnh báo kho khớp seed: 1 hết + 3 sắp hết, Hết hàng lên trước', async () => {
    renderApp('/manager');
    const items = await within(stockCard()).findAllByRole('listitem');
    expect(items.map((li) => li.querySelector('p')?.textContent)).toEqual(['Trân châu đen', 'Cà phê hạt Arabica', 'Sữa đặc', 'Bột kem béo']);
    expect(within(items[0]).getByText('Hết hàng')).toBeTruthy();
    for (const li of items.slice(1)) expect(within(li).getByText('Sắp hết')).toBeTruthy();
    expect(within(items[1]).getByText(/Khả dụng 800 \/ ngưỡng 3\.000 g/)).toBeTruthy();
    expect(within(kpi('Nguyên liệu cần nhập')).getByText('4')).toBeTruthy();
    expect(within(kpi('Nguyên liệu cần nhập')).getByText('1 hết hàng')).toBeTruthy();
    expect(within(stockCard()).getByRole('link', { name: 'Xem kho' }).getAttribute('href')).toBe('/manager/inventory');
  });

  it('kho không có hàng cần nhập vẫn hiển thị trạng thái ổn', async () => {
    server.use(http.get(url('/inventory/stock'), () => HttpResponse.json([])));
    renderApp('/manager');
    expect(await within(stockCard()).findByText('Chưa có nguyên liệu nào trong kho')).toBeTruthy();
  });

  it('không gọi thống kê hoặc kho khi tài khoản chưa được gán chi nhánh', async () => {
    window.__SMART_CAFE_CONFIG__ = { ...window.__SMART_CAFE_CONFIG__, useMock: false };
    useAuthStore.setState({ branchId: null });
    let summaryCalls = 0;
    let stockCalls = 0;
    server.use(
      http.get(url('/orders/summary'), () => {
        summaryCalls += 1;
        return summaryResponse();
      }),
      http.get(url('/inventory/stock'), () => {
        stockCalls += 1;
        return HttpResponse.json([]);
      }),
    );
    renderApp('/manager');

    expect(screen.getAllByText('Tài khoản chưa được gán chi nhánh').length).toBeGreaterThan(0);
    expect(within(kpi('Nguyên liệu cần nhập')).getByText('—')).toBeTruthy();
    expect(summaryCalls).toBe(0);
    expect(stockCalls).toBe(0);
  });
});
