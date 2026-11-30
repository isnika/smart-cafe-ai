import { staffRoleLabel } from './staff-role';

export function accountRoleLabelFromRaw(roleNameRaw?: string | null): string | null {
  const role = roleNameRaw?.trim().toLowerCase().replace(/^role[_\s-]*/, '');
  if (role !== 'cashier' && role !== 'barista') return null;
  return staffRoleLabel(role);
}
