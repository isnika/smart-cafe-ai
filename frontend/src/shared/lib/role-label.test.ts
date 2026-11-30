import { describe, expect, it } from 'vitest';
import { accountRoleLabelFromRaw } from './role-label';

describe('accountRoleLabelFromRaw', () => {
  it('labels cashier and barista roles', () => {
    expect(accountRoleLabelFromRaw('ROLE_CASHIER')).toBe('Thu ngân');
    expect(accountRoleLabelFromRaw('ROLE_BARISTA')).toBe('Pha chế');
  });

  it('returns null for roles covered by the layout fallback', () => {
    expect(accountRoleLabelFromRaw('ROLE_STAFF')).toBeNull();
    expect(accountRoleLabelFromRaw('ROLE_MANAGER')).toBeNull();
    expect(accountRoleLabelFromRaw(null)).toBeNull();
  });
});
