/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {flushPromises, mount} from '@vue/test-utils';
import {QSpinner, Quasar} from 'quasar';
import BrandMarkLoading from '../../components/BrandMarkLoading.vue';
import {httpClient} from '@digitalbazaar/http-client';

vi.mock('@digitalbazaar/http-client', () => ({httpClient: {get: vi.fn()}}));

const MARK_PATH = '/images/brand-mark.svg';
const STATUS = 'Loading your wallet...';

function mountLoading() {
  return mount(BrandMarkLoading, {
    props: {status: STATUS},
    global: {plugins: [Quasar], components: {QSpinner}}
  });
}

describe('BrandMarkLoading', () => {
  beforeEach(() => {
    httpClient.get.mockReset();
  });

  it('shows the app mark from its manifest with the status text',
    async () => {
      httpClient.get.mockResolvedValue({data: {icons: [
        {src: MARK_PATH, sizes: '64x64', type: 'image/svg+xml'}
      ]}});
      const wrapper = mountLoading();
      await flushPromises();

      const mark = wrapper.find('[data-testid="brand-mark"]');
      expect(mark.attributes('src'))
        .toBe(`${window.location.origin}${MARK_PATH}`);
      expect(mark.attributes('alt')).toBe('');
      expect(wrapper.findComponent(QSpinner).exists()).toBe(false);
      expect(wrapper.find('[role="status"]').text()).toBe(STATUS);
      wrapper.unmount();
    });

  it('shows nothing but the status text while the manifest loads', () => {
    httpClient.get.mockReturnValue(new Promise(() => {}));
    const wrapper = mountLoading();

    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.findComponent(QSpinner).exists()).toBe(false);
    expect(wrapper.find('[role="status"]').text()).toBe(STATUS);
    wrapper.unmount();
  });

  it('falls back to the spinner when the image fails to load', async () => {
    httpClient.get.mockResolvedValue({data: {icons: [
      {src: MARK_PATH, sizes: '64x64', type: 'image/svg+xml'}
    ]}});
    const wrapper = mountLoading();
    await flushPromises();

    await wrapper.find('img').trigger('error');

    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.findComponent(QSpinner).exists()).toBe(true);
    wrapper.unmount();
  });

  it.each([
    ['names no icons', () => httpClient.get.mockResolvedValue({data: {}})],
    ['cannot be fetched', () => httpClient.get.mockRejectedValue(
      Object.assign(new Error('Not Found'), {status: 404}))]
  ])('shows the spinner when the manifest %s', async (_, arrange) => {
    arrange();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = mountLoading();
    await flushPromises();

    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.findComponent(QSpinner).exists()).toBe(true);
    expect(wrapper.find('[role="status"]').text()).toBe(STATUS);
    warn.mockRestore();
    wrapper.unmount();
  });
});
