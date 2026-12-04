/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {flushPromises, mount} from '@vue/test-utils';
import {helpers, setProfiles} from '@bedrock/web-wallet';
import {config} from '@bedrock/web';
import {Quasar} from 'quasar';
import {session} from '@bedrock/web-session';
import WelcomePage from '../../routes/WelcomePage.vue';

vi.mock('@bedrock/web-wallet', async importOriginal => {
  const original = await importOriginal();
  return {
    ...original,
    helpers: {...original.helpers, createProfile: vi.fn()}
  };
});

const ACCOUNT_ID = 'urn:uuid:account';
const DESTINATION_KEY = 'bedrock-vue-wallet.pendingDestination';
const DESTINATION = '/interaction-creators/invite-request?request=x';
const PROFILE_NAME = 'Personal';
const PROFILE_OPTIONS = {didMethod: 'key', didOptions: {}};

function deferred() {
  let resolve;
  const promise = new Promise(r => {
    resolve = r;
  });
  return {promise, resolve};
}

function mountWelcome() {
  const router = {
    push: vi.fn(),
    resolve: path => path === DESTINATION ?
      {name: 'interaction-creator-invite-request', matched: [{}]} :
      {matched: []}
  };
  const wrapper = mount(WelcomePage, {
    global: {plugins: [Quasar], mocks: {$router: router}}
  });
  return {wrapper, router};
}

describe('WelcomePage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    session.data = {account: {id: ACCOUNT_ID}};
    config.vueWallet = {
      defaultProfileName: PROFILE_NAME,
      defaultProfileOptions: PROFILE_OPTIONS
    };
    helpers.createProfile.mockReset();
    helpers.createProfile.mockResolvedValue({id: 'did:key:z6MkProfile'});
    setProfiles(async () => []);
  });
  afterEach(() => {
    setProfiles();
    session.data = {};
  });

  it('creates the default profile once and goes where the holder was going',
    async () => {
      sessionStorage.setItem(DESTINATION_KEY, DESTINATION);
      const {wrapper, router} = mountWelcome();
      await flushPromises();

      expect(helpers.createProfile).toHaveBeenCalledExactlyOnceWith({
        profileContent: expect.objectContaining({name: PROFILE_NAME}),
        profileOptions: PROFILE_OPTIONS
      });
      expect(router.push).toHaveBeenCalledExactlyOnceWith(DESTINATION);
      wrapper.unmount();
    });

  it('shares one attempt when set-up runs again while the first is in flight',
    async () => {
      const lookup = deferred();
      setProfiles(() => lookup.promise);
      const {wrapper} = mountWelcome();

      const again = wrapper.vm.setUp();
      lookup.resolve([]);
      await again;
      await flushPromises();

      expect(helpers.createProfile).toHaveBeenCalledOnce();
      wrapper.unmount();
    });

  it('creates nothing when the account already has a profile', async () => {
    setProfiles(async () => [{id: 'urn:uuid:profile'}]);
    const {wrapper, router} = mountWelcome();
    await flushPromises();

    expect(helpers.createProfile).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledExactlyOnceWith({name: 'home'});
    wrapper.unmount();
  });

  it('shows an error and stays put when the profile cannot be created',
    async () => {
      helpers.createProfile.mockRejectedValue(new Error('keystore quota'));
      const {wrapper, router} = mountWelcome();
      await flushPromises();

      expect(wrapper.vm.error).toMatch(/could not be set up/);
      expect(router.push).not.toHaveBeenCalled();
      wrapper.unmount();
    });
});
