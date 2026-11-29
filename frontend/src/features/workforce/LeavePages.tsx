import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, Clock3, FileText, Search, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '@/features/auth/store';
import { storeApi } from '@/shared/api';
import { http } from '@/shared/api/http';
import type { AdminStaffProfile } from '@/shared/api/admin';
import { Button, Card, Input, Modal } from '@/shared/ui';
import type { LeaveRequest, LeaveType, ScheduleView } from '@/shared/types';

export { StaffLeavePage } from './StaffLeavePage';

const types: Record<LeaveType, string> = { Annual: 'Phép năm', Sick: 'Nghỉ ốm', Unpaid: 'Nghỉ không lương', Other: 'Khác' };
const statuses: Record<string, string> = { Pending: 'Chờ duyệt', Approved: 'Đã duyệt', Rejected: 'Từ chối', Cancelled: 'Đã hủy' };
const colors: Record<string, string> = { Pending: 'bg-amber-50 text-amber-800', Approved: 'bg-emerald-50 text-emerald-700', Rejected: 'bg-red-50 text-red-700', Cancelled: 'bg-gray-100 text-gray-600' };
const date = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('vi-VN');
const selectClass = 'mt-1.5 h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800';
const badge = (status: string) => <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${colors[status] ?? 'bg-gray-100 text-gray-700'}`}>{statuses[status] ?? status}</span>;

export function ManagerLeavePage() {
  const qc = useQueryClient();
  const accountId = useAuthStore((s) => s.user?.id);
  const branchId = useAuthStore((s) => s.branchId);
  const [status, setStatus] = useState('Pending');
  const [search, setSearch] = useState('');
  const [leaveType, setLeaveType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [action, setAction] = useState<'Approved' | 'Rejected' | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const requests = useQuery({ queryKey: ['leave-requests', 'manager', accountId, branchId], queryFn: () => storeApi.listLeaveRequests() });
  const staff = useQuery({ queryKey: ['leave-staff', accountId, branchId], queryFn: () => http.get<AdminStaffProfile[]>('/staff-profiles') });
  const all = requests.data ?? [];
  const person = (r: LeaveRequest) => staff.data?.find((s) => s.id === r.staffId);
  const name = (r: LeaveRequest) => person(r)?.userInfo?.fullName?.trim() || r.staff?.userInfo?.fullName?.trim() || 'Chưa có tên nhân viên';
  const title = (r: LeaveRequest) => person(r)?.jobTitle?.trim() || r.staff?.jobTitle?.trim() || 'Chưa cập nhật vị trí';
  const visible = all.filter((r) => (!status || r.status === status) && (!leaveType || r.leaveType === leaveType) && (!from || r.endDate >= from) && (!to || r.startDate <= to) && `${name(r)} ${r.employeeCode ?? ''} ${title(r)}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
  const selected = all.find((r) => r.id === selectedId);
  const schedules = useQuery({
    queryKey: ['leave-affected-schedules', accountId, branchId, selected?.id, selected?.staffId, selected?.startDate, selected?.endDate],
    enabled: !!selected,
    queryFn: () => http.get<ScheduleView[]>('/schedules', { query: { staff_id: selected!.staffId, from: selected!.startDate, to: selected!.endDate } }),
    staleTime: 0,
  });
  const affected = schedules.data?.filter((s) => s.staffId === selected?.staffId && s.status !== 'Cancelled');
  const decide = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 'Approved' | 'Rejected' }) => storeApi.decideLeaveRequest(id, { status: next, decisionNote: next === 'Rejected' ? note.trim() : undefined, confirmAffectedShifts: next === 'Approved' }),
    onSuccess: () => { toast.success('Đã lưu quyết định'); setAction(null); setSelectedId(null); setNote(''); setError(''); void qc.invalidateQueries({ queryKey: ['leave-requests'] }); void qc.invalidateQueries({ queryKey: ['work-schedules'] }); },
    onError: (e: unknown) => { setError(e instanceof Error ? e.message : 'Không thể xử lý yêu cầu'); void qc.invalidateQueries({ queryKey: ['leave-requests'] }); },
  });
  const openDetails = (r: LeaveRequest) => { setSelectedId(r.id); setAction(null); setNote(''); setError(''); };
  const close = () => { if (!decide.isPending) { setSelectedId(null); setAction(null); setError(''); } };
  const stats = [
    { label: 'Chờ duyệt', value: all.filter((r) => r.status === 'Pending').length, icon: Clock3, color: 'bg-amber-50 text-amber-700' },
    { label: 'Đã duyệt', value: all.filter((r) => r.status === 'Approved').length, icon: CheckCircle2, color: 'bg-emerald-50 text-emerald-700' },
    { label: 'Tổng yêu cầu', value: all.length, icon: FileText, color: 'bg-primary-50 text-primary-700' },
  ];
  return <div className="mx-auto max-w-6xl space-y-6 pb-10">
    <header><p className="mb-1 text-xs font-semibold uppercase tracking-widest text-primary-700">Quản lý chi nhánh</p><h1 className="text-h2">Duyệt nghỉ phép</h1><p className="mt-1 text-sm text-gray-600">Theo dõi yêu cầu và chủ động sắp xếp nhân sự trong chi nhánh.</p></header>
    <div className="grid gap-3 sm:grid-cols-3">{stats.map(({ label, value, icon: Icon, color }) => <Card key={label} className="flex items-center gap-4 p-5"><span className={`grid size-11 place-items-center rounded-xl ${color}`}><Icon className="size-5"/></span><div><p className="text-sm text-gray-600">{label}</p><p className="mt-1 text-2xl font-bold text-gray-900">{requests.isPending || requests.isError ? '—' : value}</p></div></Card>)}</div>
    <Card padding="lg"><div className="mb-4 flex items-center gap-2"><Search className="size-4 text-primary-700"/><h2 className="font-semibold">Tìm và lọc yêu cầu</h2></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><Input label="Nhân viên" placeholder="Tên, mã hoặc vị trí" value={search} onChange={(e) => setSearch(e.target.value)}/><label className="text-sm font-medium">Trạng thái<select aria-label="Lọc trạng thái" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tất cả trạng thái</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="text-sm font-medium">Loại nghỉ<select aria-label="Lọc loại nghỉ" className={selectClass} value={leaveType} onChange={(e) => setLeaveType(e.target.value)}><option value="">Tất cả loại nghỉ</option>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><Input label="Từ ngày" type="date" value={from} onChange={(e) => setFrom(e.target.value)}/><Input label="Đến ngày" type="date" value={to} onChange={(e) => setTo(e.target.value)}/></div>{from && to && from > to && <p role="alert" className="mt-3 text-sm text-red-700">Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.</p>}</Card>
    {staff.isError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Không tải được hồ sơ nhân viên; thông tin tên và vai trò có thể chưa đầy đủ. <button className="underline" onClick={() => void staff.refetch()}>Thử lại</button></p>}
    <Card padding="none" className="overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-5 py-4"><div><h2 className="font-heading text-lg font-semibold">Danh sách yêu cầu</h2><p className="mt-1 text-sm text-gray-600">Chọn một yêu cầu để xem chi tiết và xử lý.</p></div><span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600">{visible.length} yêu cầu</span></div>
      {requests.isPending ? <p className="p-8 text-center text-sm text-gray-600">Đang tải yêu cầu…</p> : requests.isError ? <p role="alert" className="p-8 text-center">Không tải được yêu cầu. <button className="underline" onClick={() => void requests.refetch()}>Thử lại</button></p> : from && to && from > to ? <p className="p-8 text-center text-sm text-gray-600">Vui lòng chọn khoảng ngày hợp lệ.</p> : !visible.length ? <div className="p-10 text-center text-gray-600"><CalendarDays className="mx-auto mb-3 size-8 text-gray-400"/><p className="font-medium">Không có yêu cầu phù hợp</p><p className="mt-1 text-sm">Thử thay đổi bộ lọc hoặc khoảng thời gian.</p></div> : <ul className="divide-y divide-gray-100">{visible.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-4 px-5 py-5 hover:bg-gray-50/60"><div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-50 text-primary-700"><UsersRound className="size-5"/></div><div className="min-w-48 flex-1"><p className="font-semibold text-gray-900">{staff.isPending && !r.staff?.userInfo?.fullName ? 'Đang tải tên…' : name(r)}</p><p className="mt-1 text-xs text-gray-600">{r.employeeCode || person(r)?.employeeCode || `#${r.staffId}`} · {title(r)}</p></div><div className="min-w-40"><p className="text-sm font-medium text-gray-800">{types[r.leaveType] ?? r.leaveType}</p><p className="mt-1 text-xs text-gray-600">{date(r.startDate)} – {date(r.endDate)}</p></div><div className="flex items-center gap-3">{badge(r.status)}<Button size="sm" variant="outline" onClick={() => openDetails(r)}>Xem chi tiết</Button></div></li>)}</ul>}
    </Card>
    <Modal open={!!selected} onClose={close} title={action ? (action === 'Approved' ? 'Xác nhận phê duyệt' : 'Từ chối yêu cầu') : 'Chi tiết yêu cầu nghỉ phép'} size="lg" footer={selected && <>{action ? <><Button variant="outline" disabled={decide.isPending} onClick={() => { setAction(null); setError(''); }}>Quay lại</Button><Button loading={decide.isPending} disabled={(action === 'Rejected' && !note.trim()) || (action === 'Approved' && (!affected || schedules.isFetching || schedules.isError))} onClick={() => decide.mutate({ id: selected.id, next: action })}>{action === 'Approved' ? 'Xác nhận duyệt' : 'Xác nhận từ chối'}</Button></> : <><Button variant="outline" onClick={close}>Đóng</Button>{selected.status === 'Pending' && <><Button variant="outline" onClick={() => setAction('Rejected')}>Từ chối</Button><Button onClick={() => setAction('Approved')}>Phê duyệt</Button></>}</>}</>}>
      {selected && <div className="space-y-5"><div className="rounded-xl bg-gray-50 p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-gray-900">{name(selected)}</p><p className="mt-1 text-sm text-gray-600">{selected.employeeCode || person(selected)?.employeeCode || `#${selected.staffId}`} · {title(selected)}</p></div>{badge(selected.status)}</div></div><div className="grid gap-4 text-sm sm:grid-cols-2"><div><p className="text-gray-500">Loại nghỉ</p><p className="mt-1 font-semibold">{types[selected.leaveType] ?? selected.leaveType}</p></div><div><p className="text-gray-500">Thời gian</p><p className="mt-1 font-semibold">{date(selected.startDate)} – {date(selected.endDate)}</p></div><div className="sm:col-span-2"><p className="text-gray-500">Lý do nghỉ</p><p className="mt-1 whitespace-pre-wrap break-words">{selected.reason}</p></div>{selected.decisionNote && <div className="sm:col-span-2"><p className="text-gray-500">Lý do từ chối</p><p className="mt-1 whitespace-pre-wrap break-words">{selected.decisionNote}</p></div>}{selected.reviewedAt && <div><p className="text-gray-500">Thời gian xét duyệt</p><p className="mt-1">{new Date(selected.reviewedAt).toLocaleString('vi-VN')}</p></div>}</div>
      <div><h3 className="mb-2 font-semibold">Ca làm việc bị ảnh hưởng</h3>{schedules.isPending || schedules.isFetching ? <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">Đang kiểm tra lịch làm việc…</p> : schedules.isError ? <p role="alert" className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Chưa thể tải lịch làm việc. Vui lòng <button type="button" className="font-semibold text-primary-700 underline" onClick={() => void schedules.refetch()}>thử lại</button> trước khi duyệt.</p> : !affected?.length ? <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">Không có ca làm việc nào trong thời gian nghỉ này.</p> : <><p className="mb-2 text-sm text-gray-600">Nhân viên có {affected.length} ca trong thời gian xin nghỉ. Bạn có thể xem chi tiết bên dưới để sắp xếp nhân sự phù hợp.</p><ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">{affected.map((s) => <li key={s.id} className="flex flex-wrap justify-between gap-2 px-3 py-3 text-sm"><span><strong>{date(s.workDate)}</strong> · {s.shift?.name ?? `Ca #${s.shiftId}`}{s.shift && ` (${s.shift.startTime.slice(0, 5)} – ${s.shift.endTime.slice(0, 5)})`}</span><span className="text-gray-600">{s.status === 'Leave' ? 'Nghỉ phép · cần bố trí thay thế' : s.status === 'Scheduled' ? 'Đã phân công' : s.status}</span></li>)}</ul></>}</div>
      {action === 'Approved' && !!affected?.length && <p className="rounded-lg bg-primary-50 p-3 text-sm text-primary-800">Khi duyệt, các ca chưa bắt đầu sẽ chuyển sang nghỉ phép. Bạn hãy sắp xếp người thay thế nếu cần; ca đã bắt đầu sẽ cần được xử lý riêng.</p>}
      {action === 'Rejected' && <label className="block text-sm font-medium">Lý do từ chối <span className="text-red-600">*</span><textarea aria-label="Lý do từ chối" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="mt-2 w-full rounded-lg border border-gray-300 p-3" placeholder="Nhập lý do để nhân viên được biết"/></label>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}</div>}
    </Modal>
  </div>;
}
