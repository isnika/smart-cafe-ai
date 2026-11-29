// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { http } from '@/shared/api/http';
import { StaffLeavePage } from './LeavePages';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Personal schedules', () => {
  it('shows affected assignments before the employee submits leave', async () => {
    const schedule = { id: 7, staffId: 3, shiftId: 2, workDate: '2099-01-01', status: 'Scheduled', shift: { name: 'Ca sáng', startTime: '08:00:00', endTime: '12:00:00' } };
    vi.spyOn(http, 'get').mockImplementation(async (path) => path === '/schedules/me' ? [schedule] as never : [] as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><StaffLeavePage /></QueryClientProvider>);
    await screen.findByText('Ca sáng');
    fireEvent.click(screen.getByRole('tab', { name: 'Nghỉ phép' }));
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2099-01-01' } });
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2099-01-01' } });
    expect(screen.getByText(/Bạn đã có ca làm việc trong thời gian này/)).toBeTruthy();
    expect(screen.getByText(/Ca sáng/)).toBeTruthy();
  });

  it('shows a future assignment and sends its confirmation', async () => {
    const schedule = { id: 7, branchId: 1, branchName: 'Central', staffId: 3, shiftId: 2, workDate: '2099-01-01', status: 'Scheduled', confirmationStatus: 'PENDING', staff: { jobTitle: 'Barista' }, shift: { name: 'Morning', startTime: '08:00:00', endTime: '12:00:00' } };
    vi.spyOn(http, 'get').mockImplementation(async (path) => path === '/schedules/me' ? [schedule] as never : [] as never);
    const post = vi.spyOn(http, 'post').mockResolvedValue({ ...schedule, confirmationStatus: 'CONFIRMED' } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><StaffLeavePage /></QueryClientProvider>);
    await screen.findByText(/Morning/);
    fireEvent.click(screen.getByRole('button', { name: 'Chi tiết' }));
    expect(screen.getByText('Barista')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhận ca' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/schedules/7/confirm'));
  });

  it('keeps history and leave requests accessible in their own sections', async () => {
    vi.spyOn(http, 'get').mockResolvedValue([] as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><StaffLeavePage /></QueryClientProvider>);
    await screen.findByText('Ca trong tuần');
    fireEvent.click(screen.getByRole('tab', { name: 'Lịch sử' }));
    expect(screen.getByText('Lịch sử làm việc')).toBeTruthy();
    expect(screen.getByLabelText('Từ ngày')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Nghỉ phép' }));
    expect(screen.getByText('Gửi yêu cầu nghỉ phép')).toBeTruthy();
    expect(await screen.findByText('Chưa có yêu cầu nghỉ phép nào.')).toBeTruthy();
  });

  it('filters the weekly schedule by day and restores the full week', async () => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const dateAt = (offset: number) => {
      const date = new Date(monday);
      date.setDate(date.getDate() + offset);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    const first = dateAt(0), second = dateAt(1), empty = dateAt(2);
    const format = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('vi-VN');
    const makeSchedule = (id: number, date: string, name: string) => ({ id, workDate: date, branchId: 1, shiftId: id, status: 'Scheduled', confirmationStatus: 'PENDING', shift: { name, startTime: '08:00:00', endTime: '12:00:00' } });
    vi.spyOn(http, 'get').mockImplementation(async (path) => path === '/schedules/me' ? [makeSchedule(1, first, 'Ca một'), makeSchedule(2, second, 'Ca hai')] as never : [] as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><StaffLeavePage /></QueryClientProvider>);
    await screen.findByText('Ca một');
    fireEvent.click(screen.getByRole('button', { name: `Ngày ${format(first)}, 1 ca` }));
    expect(screen.getByText('Ca một')).toBeTruthy();
    expect(screen.queryByText('Ca hai')).toBeNull();
    expect(screen.getByText(`Ca ngày ${format(first)}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `Ngày ${format(empty)}, 0 ca` }));
    expect(screen.getByText('Không có ca làm việc trong khoảng thời gian này.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xem cả tuần' }));
    expect(screen.getByText('Ca một')).toBeTruthy();
    expect(screen.getByText('Ca hai')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `Ngày ${format(first)}, 1 ca` }));
    fireEvent.click(screen.getByRole('button', { name: 'Tuần sau' }));
    expect(screen.getByText('Ca trong tuần')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xem cả tuần' })).toBeNull();
  });
});
