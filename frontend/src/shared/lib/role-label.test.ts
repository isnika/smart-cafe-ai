import { describe, expect, it } from 'vitest';
import { accountRoleLabelFromRaw } from './role-label';

describe('accountRoleLabelFromRaw', () => {
  it('maps cashier and barista role names to Vietnamese labels', () => {
    expect(accountRoleLabelFromRaw('ROLE_CASHIER')).toBe('Thu ngân');
    expect(accountRoleLabelFromRaw('Cashier')).toBe('Thu ngân');
    expect(accountRoleLabelFromRaw('ROLE_BARISTA')).toBe('Pha chế');
    expect(accountRoleLabelFromRaw('barista')).toBe('Pha chế');
  });

  it('returns null for persona roles without a specific staff title', () => {
    expect(accountRoleLabelFromRaw('ROLE_STAFF')).toBeNull();
    expect(accountRoleLabelFromRaw(null)).toBeNull();
  });
});
