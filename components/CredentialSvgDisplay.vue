<template>
  <div
    v-if="size"
    class="credential-svg-display"
    :style="{aspectRatio: `${size.width} / ${size.height}`}">
    <iframe
      sandbox=""
      :srcdoc="srcdoc"
      :title="label"
      class="credential-svg-frame" />
  </div>
</template>

<script>
/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {computed, ref, watch} from 'vue';

// the size a browser gives an SVG that states none of its own
const DEFAULT_SIZE = {width: 300, height: 150};

// Inline styles only, and no network: SVG markup is shown as it is, with any
// images or fonts it needs embedded as `data:` URLs.
const MARKUP_CSP = `default-src 'none'; img-src data:; font-src data:; ` +
  `style-src 'unsafe-inline'`;
// an SVG given by url (a `SvgRenderingTemplate2023` `id`) is loaded as an
// image, as it always has been; the frame may load images and nothing else
const URL_CSP = `default-src 'none'; img-src https: data:; ` +
  `style-src 'unsafe-inline'`;

export default {
  name: 'CredentialSvgDisplay',
  props: {
    // an image display's `content` from `getRenderedDisplays()`: an SVG data
    // URI, whose markup is shown, or the url of an SVG image
    content: {
      type: String,
      required: true
    },
    // the frame's accessible name
    label: {
      type: String,
      default: 'Credential rendering'
    }
  },
  setup(props) {
    // Refs
    const urlSize = ref(null);

    // Computed
    // `undefined` when `content` is a url, `null` when it is an SVG data URI
    // that cannot be shown
    const markup = computed(() => {
      const svg = _decodeSvgDataUri({uri: props.content});
      return svg === undefined ? undefined : _prepareMarkup({content: svg});
    });
    const url = computed(() =>
      markup.value === undefined ? props.content : undefined);
    const size = computed(() => markup.value?.size ?? urlSize.value);
    const srcdoc = computed(() => {
      if(markup.value) {
        return _frameDocument({csp: MARKUP_CSP, body: markup.value.svg});
      }
      return _frameDocument({
        csp: URL_CSP, body: `<img src="${_escapeAttribute(url.value)}" alt="">`
      });
    });

    // Watchers
    // an image's size is only known once it loads; it is loaded as an image,
    // so its script cannot run and its host needs no CORS headers
    watch(url, value => {
      urlSize.value = null;
      if(!value) {
        return;
      }
      const img = new Image();
      img.onload = () => {
        if(props.content === value) {
          urlSize.value = _sizeOrDefault({
            width: img.naturalWidth, height: img.naturalHeight
          });
        }
      };
      img.onerror = () => {
        if(props.content === value) {
          urlSize.value = DEFAULT_SIZE;
        }
      };
      img.src = value;
    }, {immediate: true});

    return {size, srcdoc};
  }
};

// The frame is sandboxed with no permissions: no script, and an opaque origin
// that shares nothing with the wallet. Its CSP stops the content reaching the
// network beyond what the CSP names.
function _frameDocument({csp, body}) {
  return '<!DOCTYPE html><html><head>' +
    `<meta http-equiv="content-security-policy" content="${csp}">` +
    '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}' +
    'body>*{display:block;width:100%;height:100%}</style>' +
    `</head><body>${body}</body></html>`;
}

// The markup in an SVG data URI, percent-encoded or base64; `undefined` if
// `uri` is not one, and `null` if it is one that cannot be decoded.
function _decodeSvgDataUri({uri}) {
  const match = /^data:image\/svg\+xml((?:;[^,]*)?),/i.exec(uri);
  if(!match) {
    return undefined;
  }
  const data = uri.slice(match[0].length);
  try {
    if(/;base64$/i.test(match[1])) {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    }
    return decodeURIComponent(data);
  } catch {
    return null;
  }
}

// Reads the SVG's size and makes it scale to the frame. `DOMParser` builds an
// inert document: nothing in it runs and nothing it references loads.
function _prepareMarkup({content}) {
  if(content === null) {
    return null;
  }
  const doc = new DOMParser().parseFromString(content, 'image/svg+xml');
  const svg = doc.documentElement;
  if(svg.localName !== 'svg' ||
    svg.namespaceURI !== 'http://www.w3.org/2000/svg') {
    // not an SVG, or not well-formed (the root is then `parsererror`)
    return null;
  }
  const viewBox = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/)
    .map(Number);
  const hasViewBox = viewBox?.length === 4 &&
    viewBox[2] > 0 && viewBox[3] > 0;
  let width = _length(svg.getAttribute('width'));
  let height = _length(svg.getAttribute('height'));
  if(hasViewBox) {
    // a side the SVG leaves out follows the viewBox's proportions
    const ratio = viewBox[3] / viewBox[2];
    width ??= height === undefined ? viewBox[2] : height / ratio;
    height ??= width * ratio;
  }
  const size = _sizeOrDefault({width, height});
  // without a viewBox, a fixed width and height crop rather than scale
  if(!hasViewBox) {
    svg.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
  }
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  return {svg: new XMLSerializer().serializeToString(svg), size};
}

// a length in px or with no unit; anything else (`%`, `em`...) is unknown here
function _length(value) {
  const match = /^\s*([\d.]+)(px)?\s*$/.exec(value ?? '');
  const number = match ? Number(match[1]) : NaN;
  return number > 0 ? number : undefined;
}

function _sizeOrDefault({width, height}) {
  return width > 0 && height > 0 ? {width, height} : DEFAULT_SIZE;
}

function _escapeAttribute(value = '') {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
</script>

<style lang="scss" scoped>
.credential-svg-display {
  // fills the width it is given, as an image shown here always has
  width: 100%;
  // clips the frame to any rounded corners the parent gives this element
  overflow: hidden;
}
.credential-svg-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  // nothing in the frame is interactive, and a frame would otherwise take
  // the swipe gestures the carousel around it needs
  pointer-events: none;
}
</style>
