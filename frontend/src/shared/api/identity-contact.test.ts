import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handlers } from '@/mocks/handlers';
import { MOCK_ACCOUNTS, MOCK_CONTACT_OTP, mockAccessToken, resetAuthMock } from '@/mocks/handlers/identity';
import { mockConfig } from '@/mocks/utils';
import { configureHttp, identityApi } from '@/shared/api';

const server = setupServer(...handlers);

beforeAll(() => server.listen());
afterAll(() => server.close());
afterEach(() => server.resetHandlers());
beforeEach(() => {
  resetAuthMock();
  mockConfig.latencyMs = 0;
  configureHttp({
    getToken: () => mockAccessToken('u-customer'),
    getAccountId: () => 'u-customer',
    onUnauthorized: undefined,
    refresh: undefined,
  });
});

describe('phone contact update', () => {
  it('requests an OTP and updates an existing phone number', async () => {
    const account = MOCK_ACCOUNTS.find((candidate) => candidate.id === 'u-customer')!;
    const newPhone = '0911111111';

    await identityApi.requestPhoneChangeOtp(newPhone);
    const saved = await identityApi.updatePhoneWithOtp({
      newPhone,
      otpCode: MOCK_CONTACT_OTP,
      currentPhone: account.phone,
    });

    expect(saved.phone).toBe(newPhone);
    expect(account.phone).toBe(newPhone);
  });

  it('adds a phone number when the account does not have one yet', async () => {
    const account = MOCK_ACCOUNTS.find((candidate) => candidate.id === 'u-customer')!;
    account.phone = null;
    const newPhone = '0911111111';

    await identityApi.requestPhoneChangeOtp(newPhone);
    const saved = await identityApi.updatePhoneWithOtp({ newPhone, otpCode: MOCK_CONTACT_OTP });

    expect(saved.phone).toBe(newPhone);
    expect(account.phone).toBe(newPhone);
  });
});
