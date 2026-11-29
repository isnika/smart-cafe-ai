export type StaffWorkRole = 'cashier' | 'barista';

export function staffWorkRoleFromRaw(roleNameRaw?: string | null): StaffWorkRole | null {
  const normalized = roleNameRaw?.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes('cashier') || normalized.includes('thu ngân')) return 'cashier';
  if (normalized.includes('barista') || normalized.includes('pha chế')) return 'barista';
  return null;
}

export function accountRoleLabelFromRaw(roleNameRaw?: string | null): string | null {
  const workRole = staffWorkRoleFromRaw(roleNameRaw);
  if (workRole === 'cashier') return 'Thu ngân';
  if (workRole === 'barista') return 'Pha chế';
  return null;
}
