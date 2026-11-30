// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { latte } from '@/test/helpers';
import { changeOnlineCartOwner, useOnlineCartStore } from './store';

describe('online cart ownership', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useOnlineCartStore.setState({ ownerId: null, fulfillmentType: null, branchId: null, lines: [], voucherCode: null, delivery: null, savedCarts: {} });
  });

  it('persists guest items, but does not persist account data', () => {
    useOnlineCartStore.getState().addLine(latte, 2);
    expect(localStorage.getItem('smartcafe.online-cart.v2')).toContain(latte.productName);
    changeOnlineCartOwner('account-a');
    expect(useOnlineCartStore.getState().lines).toHaveLength(1);
    expect(localStorage.getItem('smartcafe.online-cart.v2')).not.toContain(latte.productName);
  });

  it('clears account data on logout and switching accounts', () => {
    changeOnlineCartOwner('account-a');
    useOnlineCartStore.getState().addLine(latte);
    useOnlineCartStore.getState().setDelivery({ receiverName: 'A', phone: '123', addressLine: 'private' });
    changeOnlineCartOwner('account-b');
    expect(useOnlineCartStore.getState()).toMatchObject({ ownerId: 'account-b', lines: [], delivery: null });
    useOnlineCartStore.getState().addLine(latte);
    changeOnlineCartOwner(null);
    expect(useOnlineCartStore.getState()).toMatchObject({ ownerId: null, lines: [], delivery: null });
  });

  it('does not wipe cart lines when branch is set for the first time from null', () => {
    useOnlineCartStore.getState().addLine(latte, 1);
    expect(useOnlineCartStore.getState().lines).toHaveLength(1);
    useOnlineCartStore.getState().setBranch(1);
    expect(useOnlineCartStore.getState().lines).toHaveLength(1);
    expect(useOnlineCartStore.getState().branchId).toBe(1);
  });

  it('restores logged-in user cart lines across rehydration / reload', () => {
    changeOnlineCartOwner('account-a');
    useOnlineCartStore.getState().addLine(latte, 2);
    expect(useOnlineCartStore.getState().lines).toHaveLength(1);

    // Simulate page reload: store state resets to initial empty state before rehydration
    useOnlineCartStore.setState({ ownerId: null, lines: [], fulfillmentType: null, branchId: null });
    expect(useOnlineCartStore.getState().lines).toHaveLength(0);

    // Rehydrate as the same user
    changeOnlineCartOwner('account-a');
    expect(useOnlineCartStore.getState().lines).toHaveLength(1);
    expect(useOnlineCartStore.getState().lines[0]?.quantity).toBe(2);
  });
});
