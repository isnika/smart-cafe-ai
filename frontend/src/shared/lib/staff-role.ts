export type StaffWorkRole = 'cashier' | 'waiter' | 'barista';

export function staffWorkRoleFromRaw(roleNameRaw?: string | null): StaffWorkRole {
  const normalized = roleNameRaw?.trim().toLowerCase().replace(/[\s_-]+/g, '') ?? '';
  if (normalized.includes('cashier') || normalized.includes('thungan')) return 'cashier';
  if (normalized.includes('barista') || normalized.includes('phache')) return 'barista';
  return 'waiter';
}

export function staffRoleLabel(roleNameRaw?: string | null): string {
  const role = staffWorkRoleFromRaw(roleNameRaw);
  if (role === 'cashier') return 'Thu ngân';
  if (role === 'barista') return 'Pha chế';
  return 'Phục vụ';
}
