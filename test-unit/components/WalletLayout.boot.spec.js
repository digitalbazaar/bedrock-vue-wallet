/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {QSpinner, Quasar} from 'quasar';
import BrandMarkLoading from '../../components/BrandMarkLoading.vue';
import {mount} from '@vue/test-utils';
import {rootData} from '../../lib/rootData.js';
import WalletLayout from '../../components/WalletLayout.vue';

vi.mock('@digitalbazaar/http-client', () => ({
  httpClient: {get: vi.fn().mockReturnValue(new Promise(() => {}))}
}));
vi.mock('vue-router', () => ({
  useRoute: () => ({meta: {}, name: '/'}),
  useRouter: () => ({push: vi.fn()})
}));

function mountLayout() {
  return mount(WalletLayout, {
    global: {
      plugins: [Quasar],
      components: {QSpinner},
      stubs: {WalletHeader: true, RouterView: true}
    }
  });
}

describe('WalletLayout while the app boots', () => {
  afterEach(() => {
    rootData.ready = false;
  });

  it('shows the brand mark loading state until the app is ready', async () => {
    rootData.ready = false;
    const wrapper = mountLayout();

    const loading = wrapper.findComponent(BrandMarkLoading);
    expect(loading.exists()).toBe(true);
    expect(loading.text()).toBe('Loading your wallet...');
    expect(wrapper.find('router-view-stub').exists()).toBe(false);

    rootData.ready = true;
    await wrapper.vm.$nextTick();
    expect(wrapper.find('router-view-stub').exists()).toBe(true);
    wrapper.unmount();
  });
});
