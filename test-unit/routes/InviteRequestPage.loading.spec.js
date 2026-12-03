/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {flushPromises, mount} from '@vue/test-utils';
import {QSpinner, Quasar} from 'quasar';
import {completeInteractionChain} from '@bedrock/web-wallet';
import {config} from '@bedrock/web';
import {httpClient} from '@digitalbazaar/http-client';
import InviteRequestPage from '../../routes/InviteRequestPage.vue';

vi.mock('@bedrock/web-wallet', async importOriginal => ({
  ...await importOriginal(),
  completeInteractionChain: vi.fn(),
  exchanges: {start: vi.fn(), ClientInteraction: vi.fn()},
  presentations: {createSignOptions: vi.fn()}
}));
vi.mock('@bedrock/web-session', () => ({
  session: {data: {account: {id: 'urn:uuid:account'}}}
}));
vi.mock('@digitalbazaar/http-client', () => ({httpClient: {get: vi.fn()}}));

const ORIGIN = 'https://coordinator.example';
const INTERACTION_URL = `${ORIGIN}/interactions/1?iuv=1`;
const MARK_PATH = '/images/brand-mark.svg';
const WORKING_STATUS = 'Getting your credentials...';

function mountPage() {
  return mount(InviteRequestPage, {
    global: {
      plugins: [Quasar],
      components: {QSpinner},
      stubs: {ShareCredentials: true, StoreCredentials: true},
      mocks: {
        $route: {query: {request: INTERACTION_URL}},
        $router: {push: vi.fn()}
      }
    }
  });
}

describe('InviteRequestPage while the exchange starts', () => {
  beforeEach(() => {
    config.vueWallet = {interactionCreator: {allowedOrigins: [ORIGIN]}};
    completeInteractionChain.mockReset();
    completeInteractionChain.mockReturnValue(new Promise(() => {}));
    httpClient.get.mockReset();
  });

  it('shows the app brand mark from its web app manifest', async () => {
    httpClient.get.mockResolvedValue({data: {icons: [
      {src: MARK_PATH, sizes: '64x64', type: 'image/svg+xml'}
    ]}});
    const wrapper = mountPage();
    await flushPromises();

    const {origin} = window.location;
    expect(httpClient.get).toHaveBeenCalledWith(
      `${origin}/manifest.json`, expect.anything());
    const mark = wrapper.find('[data-testid="invite-request-mark"]');
    expect(mark.attributes('src')).toBe(`${origin}${MARK_PATH}`);
    expect(mark.attributes('alt')).toBe('');
    expect(wrapper.findComponent(QSpinner).exists()).toBe(false);
    const status = wrapper.find('[role="status"]');
    expect(status.text()).toBe(WORKING_STATUS);
    wrapper.unmount();
  });

  it('falls back to the spinner when the mark image fails to load',
    async () => {
      httpClient.get.mockResolvedValue({data: {icons: [
        {src: MARK_PATH, sizes: '64x64', type: 'image/svg+xml'}
      ]}});
      const wrapper = mountPage();
      await flushPromises();

      await wrapper.find('[data-testid="invite-request-mark"]')
        .trigger('error');

      expect(wrapper.find('[data-testid="invite-request-mark"]').exists())
        .toBe(false);
      expect(wrapper.findComponent(QSpinner).exists()).toBe(true);
      wrapper.unmount();
    });

  it.each([
    ['names no icons', () => httpClient.get.mockResolvedValue({data: {}})],
    ['cannot be fetched', () => httpClient.get.mockRejectedValue(
      Object.assign(new Error('Not Found'), {status: 404}))]
  ])('shows the spinner when the manifest %s', async (_, arrange) => {
    arrange();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountPage();
    await flushPromises();

    expect(wrapper.find('[data-testid="invite-request-mark"]').exists())
      .toBe(false);
    expect(wrapper.findComponent(QSpinner).exists()).toBe(true);
    expect(wrapper.find('[role="status"]').text()).toBe(WORKING_STATUS);
    wrapper.unmount();
  });
});
