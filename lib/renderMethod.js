/*!
 * Copyright (c) 2026 Digital Bazaar, Inc. All rights reserved.
 */
import {date} from 'quasar';
import {fetchText} from './documentLoader.js';
import Mustache from 'mustache';

const {formatDate} = date;

const TEMPLATE_RENDER_METHOD = 'TemplateRenderMethod';
const HTML_RENDER_SUITE = 'html';

// The media type a render suite produces when the issuer states none.
// `outputPreference` is optional and nothing in circulation carries it yet, so
// without this every existing credential drops out of preference ordering and
// the choice collapses back to declaration order.
const SUITE_MEDIA_TYPE = {
  SvgRenderingTemplate2023: 'image/svg+xml',
  SvgRenderingTemplate2024: 'image/svg+xml',
  [HTML_RENDER_SUITE]: 'text/html'
};

// `application/html` is what the render-method spec's own `html` suite example
// writes, and it is not an IANA registration. Ranking a credential last for
// having followed the spec would be the wrong failure.
const MEDIA_TYPE_ALIASES = new Map([['application/html', 'text/html']]);

/*
 * Functions available to a Mustache template.
 * See: https://github.com/janl/mustache.js#functions
 */
const formattingFunctions = {
  formatDate: () => (text, render) => formatDate(render(text), 'YYYY-MM-DD')
};

/**
 * Wraps a `@set` value that may legitimately appear unwrapped in JSON.
 *
 * @param {*} value - The value to normalize.
 *
 * @returns {Array} The value as an array; empty when absent.
 */
function _toArray(value) {
  if(Array.isArray(value)) {
    return value;
  }
  if(value === undefined || value === null) {
    return [];
  }
  return [value];
}

/**
 * Reads what a render method says a rendering IS, across two vocabulary
 * generations that disagree about where the terms live.
 *
 * @param {object} renderMethod - The render method to describe.
 * @param {string} suiteKey - Its suite, for the media-type default.
 *
 * @returns {object} The `name`, `mediaType`, `accessMode` and `style`.
 */
function _describe(renderMethod, suiteKey) {
  const {name = '', outputPreference = {}} = renderMethod;
  const {style} = outputPreference;
  // earlier render-method contexts carry `mediaType` on the render method
  // itself; later ones moved it inside `outputPreference`. Credentials in
  // circulation are written against both, so read either.
  const mediaType = outputPreference.mediaType ?? renderMethod.mediaType;
  const declared = typeof mediaType === 'string' ?
    mediaType.toLowerCase() : undefined;
  // the render-method JSON-LD context names this term `mode`; the spec prose
  // calls it `accessMode`. Reading only one silently drops the access mode of
  // every credential that used the other spelling.
  const mode = outputPreference.mode ?? outputPreference.accessMode;
  return {
    name,
    mediaType: MEDIA_TYPE_ALIASES.get(declared) ?? declared ??
      SUITE_MEDIA_TYPE[suiteKey],
    accessMode: _toArray(mode),
    style
  };
}

/**
 * Renders one `SvgRenderingTemplate2024`: the template comes inline or from a
 * url, then credential values are substituted into it.
 *
 * @param {object} options - The options to use.
 * @param {string} [options.template] - An inline SVG template.
 * @param {string} [options.url] - Where to fetch the template from.
 * @param {object} options.values - The credential supplying the values.
 * @param {Function} options.loadDocument - Loads a url, answering its text.
 *
 * @returns {Promise<string>} An SVG data URI.
 */
async function _renderTemplate2024({template, url, values, loadDocument}) {
  let svg = template;
  // the inline template travels inside the signed credential and a fetched one
  // does not, so an inline template wins when both are present
  if(!svg) {
    svg = await loadDocument({url});
  }
  const rendered = Mustache.render(
    svg, {...values, ...formattingFunctions});
  // not `btoa`: it is Latin-1 only, so a credential holding any character
  // above U+00FF (a name in Chinese, Japanese, Korean, Arabic...) threw and
  // lost its artwork entirely
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rendered)}`;
}

/**
 * Returns the render methods a credential declares, always as an array.
 * `renderMethod` is `@container: @set`, so a single value may appear
 * unwrapped: a bare object reads as no render methods at all through
 * `.length`, and a bare string throws out of `.map`.
 *
 * @param {object} options - The options to use.
 * @param {object} options.credential - The credential to read.
 *
 * @returns {Array} The render methods, empty if the credential declares none.
 */
export function getRenderMethods({credential}) {
  return _toArray(credential?.renderMethod);
}

/**
 * Produces the renderings a credential declares for itself. A credential with
 * no supported render method yields none, which is the caller's cue to fall
 * back to its own presentation.
 *
 * An image display carries its `content`, an SVG data URI already rendered or
 * the url of an SVG image. It is issuer-controlled, so the wallet shows it in
 * a sandboxed frame (`CredentialSvgDisplay`) rather than as an image. An html
 * display carries only its `renderMethod`: the `html` suite runs issuer script
 * inside a sandboxed frame, so it can only be rendered by whoever owns a mount
 * point in the DOM.
 *
 * A render method may name a url rather than carry its template inline, so
 * rendering one can mean reaching an issuer-controlled host. This function
 * does not decide how: it is handed a loader and calls it. The default is the
 * one this package configures centrally, and a deployment routing its
 * requests through a proxy or an OHTTP relay substitutes its own without
 * anything here changing.
 *
 * @param {object} options - The options to use.
 * @param {object} options.credential - The credential to render.
 * @param {Function} [options.loadDocument] - Loads a url, answering its text.
 *
 * @returns {Promise<Array<object>>} Displays, in the order the credential
 *   declares them.
 */
export async function getRenderedDisplays({
  credential, loadDocument = fetchText
} = {}) {
  const renderMethods = getRenderMethods({credential});
  if(renderMethods.length === 0) {
    return [];
  }
  // `forEach` does not await an async callback, so a fetched template could be
  // pushed after a render method declared later; resolve them all first and
  // return them in the order the credential declares them
  const resolved = await Promise.all(renderMethods.map(async renderMethod => {
    const {type} = renderMethod;
    try {
      if(type === 'SvgRenderingTemplate2023') {
        // the id is itself the image
        return renderMethod.id ? {
          kind: 'image', content: renderMethod.id,
          ..._describe(renderMethod, type)
        } : null;
      }
      if(type === 'SvgRenderingTemplate2024') {
        const content = await _renderTemplate2024({
          template: renderMethod.template, url: renderMethod.url,
          values: credential, loadDocument
        });
        return {kind: 'image', content, ..._describe(renderMethod, type)};
      }
      if(type === TEMPLATE_RENDER_METHOD &&
        renderMethod.renderSuite === HTML_RENDER_SUITE) {
        return {
          kind: 'html', renderMethod,
          ..._describe(renderMethod, HTML_RENDER_SUITE)
        };
      }
    } catch(e) {
      // one template that cannot be fetched or rendered must not take the
      // whole displays tab down with it
      console.error('Failed to render credential render method', type, e);
    }
    return null;
  }));
  return resolved.filter(display => display !== null);
}
