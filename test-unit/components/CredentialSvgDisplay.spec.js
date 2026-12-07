/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {flushPromises, mount} from '@vue/test-utils';
import CredentialSvgDisplay from '../../components/CredentialSvgDisplay.vue';

const SVG_NS = 'http://www.w3.org/2000/svg';

const mountWith = props => mount(CredentialSvgDisplay, {props});
// as `getRenderedDisplays()` encodes a rendered `SvgRenderingTemplate2024`
const toDataUri = svg =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// the frame's document, parsed back so its parts can be checked
function frameDocument(wrapper) {
  const srcdoc = wrapper.find('iframe').attributes('srcdoc');
  return new DOMParser().parseFromString(srcdoc, 'text/html');
}

const cspOf = doc => doc.querySelector(
  'meta[http-equiv="content-security-policy"]').getAttribute('content');

describe('CredentialSvgDisplay', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('with an SVG data URI', () => {
    it('renders it in a frame sandboxed with no permissions', () => {
      const wrapper = mountWith({
        content: toDataUri(`<svg xmlns="${SVG_NS}" width="40" height="40">` +
          '<text>Card</text></svg>')
      });
      const frame = wrapper.find('iframe');
      // present and empty: no scripts and an opaque origin
      expect(frame.attributes('sandbox')).toBe('');
      const doc = frameDocument(wrapper);
      expect(doc.querySelector('svg text').textContent).toBe('Card');
    });

    it('gives the frame a CSP that blocks the network', () => {
      const wrapper = mountWith({
        content: toDataUri(`<svg xmlns="${SVG_NS}"/>`)
      });
      const csp = cspOf(frameDocument(wrapper));
      expect(csp).toContain('default-src \'none\'');
      expect(csp).toContain('img-src data:;');
      expect(csp).not.toContain('https:');
    });

    it.each([
      ['width and height', 'width="40" height="20"', '40 / 20'],
      ['a viewBox only', 'viewBox="0 0 30 10"', '30 / 10'],
      ['a width and a viewBox', 'width="60" viewBox="0 0 30 10"', '60 / 20'],
      ['a height and a viewBox', 'height="20" viewBox="0 0 30 10"',
        '60 / 20'],
      ['px lengths', 'width="40px" height="20px"', '40 / 20'],
      ['relative lengths and a viewBox',
        'width="100%" height="2em" viewBox="0 0 30 10"', '30 / 10'],
      ['no size at all', '', '300 / 150']
    ])('takes its size from %s', (_label, attributes, expected) => {
      const wrapper = mountWith({
        content: toDataUri(`<svg xmlns="${SVG_NS}" ${attributes}/>`)
      });
      const {style} = wrapper.find('.credential-svg-display').element;
      expect(style.aspectRatio).toBe(expected);
    });

    it('scales an SVG that has no viewBox instead of cropping it', () => {
      const wrapper = mountWith({
        content: toDataUri(
          `<svg xmlns="${SVG_NS}" width="40" height="20"/>`)
      });
      const svg = frameDocument(wrapper).querySelector('svg');
      expect(svg.getAttribute('viewBox')).toBe('0 0 40 20');
      expect(svg.getAttribute('width')).toBe('100%');
      expect(svg.getAttribute('height')).toBe('100%');
    });

    it('decodes a base64 data URI, as a 2023 id may be', () => {
      const svg = `<svg xmlns="${SVG_NS}" width="40" height="20">` +
        '<text>张伟</text></svg>';
      const bytes = new TextEncoder().encode(svg);
      const base64 = btoa(String.fromCharCode(...bytes));
      const wrapper = mountWith({
        content: `data:image/svg+xml;base64,${base64}`
      });
      const doc = frameDocument(wrapper);
      expect(doc.querySelector('svg text').textContent).toBe('张伟');
      expect(cspOf(doc)).not.toContain('https:');
    });

    it.each([
      ['malformed markup', toDataUri(`<svg xmlns="${SVG_NS}">`)],
      ['a non-SVG root',
        toDataUri('<html xmlns="http://www.w3.org/1999/xhtml"/>')],
      ['an svg element outside the SVG namespace', toDataUri('<svg/>')],
      ['broken percent-encoding', 'data:image/svg+xml,%E0%A4%A'],
      ['broken base64', 'data:image/svg+xml;base64,!!!']
    ])('renders nothing for %s', (_label, content) => {
      const wrapper = mountWith({content});
      expect(wrapper.find('iframe').exists()).toBe(false);
    });
  });

  describe('with an image url', () => {
    // jsdom loads no images, so the image's size is stubbed
    function stubImage({width, height, fail = false}) {
      vi.stubGlobal('Image', class {
        set src(_url) {
          queueMicrotask(() => fail ? this.onerror() : (
            this.naturalWidth = width, this.naturalHeight = height,
            this.onload()));
        }
      });
    }

    it('renders it as an image in a sandboxed frame, at its own size',
      async () => {
        stubImage({width: 40, height: 20});
        const wrapper = mountWith({content: 'https://issuer.example/card.svg'});
        await flushPromises();
        expect(wrapper.find('iframe').attributes('sandbox')).toBe('');
        const doc = frameDocument(wrapper);
        expect(doc.querySelector('img').getAttribute('src'))
          .toBe('https://issuer.example/card.svg');
        expect(wrapper.find('.credential-svg-display').element.style
          .aspectRatio).toBe('40 / 20');
      });

    it('lets the frame load images and nothing else', async () => {
      stubImage({width: 40, height: 20});
      const wrapper = mountWith({content: 'https://issuer.example/card.svg'});
      await flushPromises();
      const csp = cspOf(frameDocument(wrapper));
      expect(csp).toContain('default-src \'none\'');
      expect(csp).toContain('img-src https: data:;');
    });

    it('cannot break out of the image\'s src attribute', async () => {
      stubImage({width: 40, height: 20});
      const url = 'https://issuer.example/"><script>alert(1)</script>';
      const wrapper = mountWith({content: url});
      await flushPromises();
      const doc = frameDocument(wrapper);
      expect(doc.querySelector('script')).toBe(null);
      expect(doc.querySelector('img').getAttribute('src')).toBe(url);
    });

    it('falls back to a default size when the image fails to load',
      async () => {
        stubImage({fail: true});
        const wrapper = mountWith({content: 'https://issuer.example/missing.svg'});
        await flushPromises();
        expect(wrapper.find('.credential-svg-display').element.style
          .aspectRatio).toBe('300 / 150');
      });
  });
});
