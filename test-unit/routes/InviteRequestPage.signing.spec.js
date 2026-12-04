/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  completeInteractionChain, exchanges, presentations
} from '@bedrock/web-wallet';
import {flushPromises, mount} from '@vue/test-utils';
import {config} from '@bedrock/web';
import InviteRequestPage from '../../routes/InviteRequestPage.vue';
import {Quasar} from 'quasar';

vi.mock('@bedrock/web-wallet', async importOriginal => ({
  ...await importOriginal(),
  completeInteractionChain: vi.fn(),
  exchanges: {start: vi.fn(), ClientInteraction: vi.fn()},
  presentations: {createSignOptions: vi.fn()}
}));
vi.mock('@bedrock/web-session', () => ({
  session: {data: {account: {id: 'urn:uuid:account'}}}
}));

const ORIGIN = 'https://coordinator.example';
const INTERACTION_URL = `${ORIGIN}/interactions/1?iuv=1`;
const VPR = {
  query: {type: 'DIDAuthentication', acceptedMethods: [{method: 'key'}]},
  challenge: 'z1Challenge',
  domain: ORIGIN
};
const PROFILE_ID = 'did:key:z6MkProfile';
const AUTHN_OPTION = {type: 'Profile', value: {id: PROFILE_ID}};
const SIGN_OPTIONS = {controller: PROFILE_ID, suite: {type: 'test-suite'}};

function mountPage() {
  return mount(InviteRequestPage, {
    global: {
      plugins: [Quasar],
      stubs: {
        BrandMarkLoading: true, ShareCredentials: true, StoreCredentials: true
      },
      mocks: {
        $route: {query: {request: INTERACTION_URL}},
        $router: {push: vi.fn()}
      }
    }
  });
}

// what ShareCredentials emits once the holder picks a profile and shares
function shareEvent(presentation) {
  return {
    presentation,
    profileId: PROFILE_ID,
    authnOption: AUTHN_OPTION,
    verifiablePresentationRequest: VPR,
    waitUntil: promise => promise
  };
}

describe('InviteRequestPage answers a presentation request', () => {
  let answered;

  beforeEach(() => {
    config.vueWallet = {interactionCreator: {allowedOrigins: [ORIGIN]}};
    answered = undefined;
    completeInteractionChain.mockReset();
    presentations.createSignOptions.mockReset();
    presentations.createSignOptions.mockResolvedValue(SIGN_OPTIONS);
    completeInteractionChain.mockImplementation(
      async ({onPresentationRequest}) => {
        answered = await onPresentationRequest(
          {verifiablePresentationRequest: VPR, origin: ORIGIN});
      });
  });

  it('with the holder set and signOptions for the chosen profile',
    async () => {
      const wrapper = mountPage();
      await flushPromises();
      const presentation = {
        '@context': ['https://www.w3.org/ns/credentials/v2'],
        type: ['VerifiablePresentation']
      };
      wrapper.findComponent({name: 'ShareCredentials'}).vm.$emit(
        'share', shareEvent(presentation));
      await flushPromises();

      expect(presentations.createSignOptions).toHaveBeenCalledWith({
        profileId: PROFILE_ID,
        authnOption: AUTHN_OPTION,
        verifiablePresentationRequest: VPR
      });
      expect(answered.signOptions).toBe(SIGN_OPTIONS);
      expect(answered.verifiablePresentation.holder).toBe(PROFILE_ID);
      expect(answered.verifiablePresentation.type).toEqual(
        ['VerifiablePresentation']);
      wrapper.unmount();
    });

  it('hands the chain its exchange interfaces and a continue check',
    async () => {
      completeInteractionChain.mockResolvedValue(
        {credentials: [], exchangeCount: 1, redirectUrl: null});
      const wrapper = mountPage();
      await flushPromises();

      const [[options]] = completeInteractionChain.mock.calls;
      expect(options).toMatchObject({
        interactionUrl: INTERACTION_URL,
        createInteraction: expect.any(Function),
        startExchange: expect.any(Function),
        onBeforeContinue: expect.any(Function)
      });
      expect(options).not.toHaveProperty('followRedirectUrl');
      const interaction = {interactionUrl: INTERACTION_URL};
      await options.startExchange({interaction});
      expect(exchanges.start).toHaveBeenCalledExactlyOnceWith({interaction});
      wrapper.unmount();
    });

  it('says the site could not verify it when the exchange refuses it',
    async () => {
      const refused = Object.assign(new Error('Verification error(s).'), {
        status: 400,
        data: {
          name: 'DataError',
          message: 'Verification error(s).',
          details: {presentationResult: {verified: false}}
        }
      });
      completeInteractionChain.mockRejectedValue(refused);
      const wrapper = mountPage();
      await flushPromises();

      expect(wrapper.vm.error.message).toMatch(/could not verify/);
      expect(wrapper.vm.error.retryable).toBe(false);
      wrapper.unmount();
    });

  it('still says to check the connection for other failures', async () => {
    completeInteractionChain.mockRejectedValue(new TypeError('fetch failed'));
    const wrapper = mountPage();
    await flushPromises();

    expect(wrapper.vm.error.message).toMatch(/Check your connection/);
    expect(wrapper.vm.error.retryable).toBe(true);
    wrapper.unmount();
  });
});
