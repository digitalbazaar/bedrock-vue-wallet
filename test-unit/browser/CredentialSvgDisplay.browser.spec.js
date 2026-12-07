/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {afterEach, describe, expect, it} from 'vitest';
import {commands} from 'vitest/browser';
import CredentialSvgDisplay from '../../components/CredentialSvgDisplay.vue';
import {mount} from '@vue/test-utils';

// Needs a real engine: whether script runs or a request is made inside a
// sandboxed frame is decided by the browser, which jsdom does not model.

const SVG_NS = 'http://www.w3.org/2000/svg';
const PROBE = 'https://svg-probe.invalid/';

const svgWith = inner =>
  `<svg xmlns="${SVG_NS}" width="40" height="40">${inner}` +
  '<rect width="40" height="40" fill="blue"/></svg>';

// as `getRenderedDisplays()` encodes a rendered `SvgRenderingTemplate2024`
const toDataUri = svg =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

const loaded = frame => new Promise(resolve =>
  frame.addEventListener('load', resolve, {once: true}));

// a frame with the same markup and no sandbox or CSP, where script runs and
// requests are made, so a test can tell the markup would have done so
function appendControl({markup}) {
  const control = document.createElement('iframe');
  control.srcdoc = markup;
  document.body.append(control);
  return control;
}

describe('CredentialSvgDisplay in a browser', () => {
  let wrapper;
  let control;
  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    control?.remove();
    control = null;
  });

  it('runs no script from an SVG data URI', async () => {
    const markup = svgWith(
      '<script>parent.postMessage(\'svg-script\', \'*\')</script>')
      .replace('<svg ',
        '<svg onload="parent.postMessage(\'svg-onload\', \'*\')" ');

    const fromDisplay = [];
    const fromControl = new Set();
    let controlRan;
    const ran = new Promise(resolve => controlRan = resolve);
    const listener = event => {
      if(control && event.source === control.contentWindow) {
        fromControl.add(event.data);
        if(fromControl.has('svg-script') && fromControl.has('svg-onload')) {
          controlRan();
        }
      } else {
        fromDisplay.push(event.data);
      }
    };
    globalThis.addEventListener('message', listener);
    try {
      wrapper = mount(CredentialSvgDisplay, {
        props: {content: toDataUri(markup)}, attachTo: document.body
      });
      const frame = wrapper.find('iframe').element;
      expect(frame.getAttribute('sandbox')).toBe('');
      await loaded(frame);

      control = appendControl({markup});
      // any message from the display, which loaded first, arrives before these
      await ran;

      expect(fromDisplay).toEqual([]);
    } finally {
      globalThis.removeEventListener('message', listener);
    }
  });

  it('loads nothing over the network from an SVG data URI', async () => {
    const markupFor = name => svgWith(`<image href="${PROBE}${name}.png" ` +
      'width="10" height="10"/>');
    await commands.startRequestLog(PROBE);
    let log;
    try {
      wrapper = mount(CredentialSvgDisplay, {
        props: {content: toDataUri(markupFor('display'))},
        attachTo: document.body
      });
      await loaded(wrapper.find('iframe').element);

      control = appendControl({markup: markupFor('control')});
      // the display loaded first, so its own request, if any, has ended by
      // the time the control's has
      await expect.poll(async () => (await commands.readRequestLog(PROBE))
        .find(entry => entry.url === `${PROBE}control.png`)?.outcome)
        .toBeTruthy();
    } finally {
      log = await commands.stopRequestLog(PROBE);
    }
    // the control reached the network: its `.invalid` host failed to resolve
    expect(log.find(entry => entry.url === `${PROBE}control.png`).outcome)
      .toBe('net::ERR_NAME_NOT_RESOLVED');
    // Chromium reports the display's request, but its CSP stops it before it
    // leaves the browser; any request of the display's must end that way
    const fromDisplay = log.filter(
      entry => entry.url !== `${PROBE}control.png`);
    for(const entry of fromDisplay) {
      expect(entry).toEqual({url: `${PROBE}display.png`, outcome: 'csp'});
    }
  });

  it('shows an SVG url as an image, sized from the image itself',
    async () => {
      // served over http here, so the frame's CSP (`https:` images only)
      // keeps it out of the frame; the size is read by the wallet itself
      const url = new URL('./fixtures/card.svg', import.meta.url).href;
      wrapper = mount(CredentialSvgDisplay, {
        props: {content: url}, attachTo: document.body
      });
      // shown once the image's size is known
      await expect.poll(() => wrapper.find('iframe').exists()).toBe(true);
      const {style} = wrapper.find('.credential-svg-display').element;
      expect(style.aspectRatio).toBe('40 / 20');
    });
});
