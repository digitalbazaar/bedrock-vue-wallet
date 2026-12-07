/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {describe, expect, it} from 'vitest';
import {getRenderedDisplays} from '../../lib/renderMethod.js';

// Needs a real engine: jsdom will hand back any string as a data URI without
// ever decoding it, so a URI that no browser can actually load still passes a
// jsdom assertion. The encoding is the thing under test here -- `btoa` lost
// the artwork of every credential with a name above U+00FF -- so it has to be
// a real image decoder that says whether the result loads.
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">' +
  '<title>{{name}}</title><rect width="40" height="40" fill="blue"/></svg>';

const load = src => new Promise(resolve => {
  const img = new Image();
  img.onload = () => resolve({ok: true, width: img.naturalWidth});
  img.onerror = () => resolve({ok: false});
  img.src = src;
});

describe('getRenderedDisplays in a browser', () => {
  it.each([
    ['ASCII', 'Card'],
    ['Chinese', '张伟'],
    ['Arabic', 'محمد']
  ])('produces a data URI a browser can decode for a %s name',
    async (_label, name) => {
      const [display] = await getRenderedDisplays({
        credential: {
          '@context': ['https://www.w3.org/ns/credentials/v2'],
          type: ['VerifiableCredential'],
          name,
          renderMethod: [{type: 'SvgRenderingTemplate2024', template: SVG}]
        }
      });
      const result = await load(display.content);
      expect(result.ok, `${name} should decode as an image`).toBe(true);
      expect(result.width).toBe(40);
    });

  // Needs a real engine: whether script in an SVG runs depends on how a
  // browser loads it, which jsdom does not model. The wallet shows the
  // rendered data URI only as an image (`<img>` or `<q-img>`), and a browser
  // runs no script in an SVG loaded as an image.
  it('runs no script from an SVG template', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" ' +
      'height="40" onload="parent.postMessage(\'svg-onload\', \'*\')">' +
      '<script>parent.postMessage(\'svg-script\', \'*\')</script>' +
      '<rect width="40" height="40" fill="blue"/></svg>';
    const [display] = await getRenderedDisplays({
      credential: {
        '@context': ['https://www.w3.org/ns/credentials/v2'],
        type: ['VerifiableCredential'],
        renderMethod: [{type: 'SvgRenderingTemplate2024', template: svg}]
      }
    });

    // control: the same URI in a frame, where SVG script does run, so the
    // test can tell that the script would have run if loaded another way
    const control = document.createElement('iframe');
    const fromImage = [];
    const fromControl = new Set();
    let controlRan;
    const ran = new Promise(resolve => controlRan = resolve);
    const listener = event => {
      if(event.source === control.contentWindow) {
        fromControl.add(event.data);
        if(fromControl.has('svg-script') && fromControl.has('svg-onload')) {
          controlRan();
        }
      } else {
        fromImage.push(event.data);
      }
    };
    globalThis.addEventListener('message', listener);
    try {
      const result = await load(display.content);
      expect(result.ok, 'the SVG should still load as an image').toBe(true);

      control.src = display.content;
      document.body.append(control);
      // any message from the image, which loaded first, arrives before these
      await ran;

      expect(fromImage).toEqual([]);
    } finally {
      globalThis.removeEventListener('message', listener);
      control.remove();
    }
  });
});
