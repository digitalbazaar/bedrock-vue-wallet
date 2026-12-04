/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {flushPromises, mount} from '@vue/test-utils';
import LoginPage from '../../routes/LoginPage.vue';
import {provisionDefaultProfile} from '../../lib/firstRun.js';
import {Quasar} from 'quasar';
import {session} from '@bedrock/web-session';

vi.mock('../../lib/firstRun.js', () => ({
  provisionDefaultProfile: vi.fn(async () => {}),
  takePendingDestination: vi.fn(() => undefined)
}));

vi.mock('../../components/LoginForm.vue', () => ({
  default: {name: 'LoginForm', render: () => null}
}));

const ACCOUNT_ID = 'urn:uuid:account';

const mountLogin = () => {
  const router = {push: vi.fn()};
  const wrapper = mount(LoginPage, {
    global: {
      plugins: [Quasar],
      mocks: {$router: router}
    }
  });
  return {wrapper, router};
};

describe('LoginPage profile creation', () => {
  beforeEach(() => {
    provisionDefaultProfile.mockClear();
    session.data.account = {id: ACCOUNT_ID};
  });

  it('creates the default profile, then goes home', async () => {
    const {wrapper, router} = mountLogin();
    await wrapper.vm.login();
    await flushPromises();
    expect(provisionDefaultProfile).toHaveBeenCalledExactlyOnceWith(
      {accountId: ACCOUNT_ID});
    expect(router.push).toHaveBeenCalledExactlyOnceWith({name: 'home'});
  });
});
