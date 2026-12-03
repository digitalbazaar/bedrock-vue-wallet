<template>
  <div
    class="brand-mark-loading"
    role="status">
    <div class="working-mark row items-center justify-center">
      <img
        v-if="brandMark"
        :src="brandMark"
        alt=""
        class="brand-mark"
        :data-testid="markTestid"
        @error="brandMark = null">
      <q-spinner
        v-else-if="brandMark === null"
        color="primary"
        size="3rem" />
    </div>
    <p class="loading-status text-center">
      {{status}}
    </p>
  </div>
</template>

<script>
/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {WebAppManifestClient} from '@digitalbazaar/web-app-manifest-utils';

const manifestClient = new WebAppManifestClient();

/* The app's square mark reaches this library only through its web app
manifest: `branding.logo` is the header wordmark. */
export default {
  name: 'BrandMarkLoading',
  props: {
    status: {
      type: String,
      required: true
    },
    markTestid: {
      type: String,
      default: 'brand-mark'
    }
  },
  data() {
    return {
      // undefined while the manifest loads, null when the app names no mark
      brandMark: undefined
    };
  },
  created() {
    this.loadBrandMark();
  },
  methods: {
    async loadBrandMark() {
      const {origin} = window.location;
      try {
        const manifest = await manifestClient.getManifest({origin});
        if(!manifest?.icons?.length) {
          this.brandMark = null;
          return;
        }
        const {src} = await manifestClient.getManifestIcon(
          {size: 64, manifest, origin});
        this.brandMark = src;
      } catch(e) {
        console.warn('Could not read the web app manifest; showing the ' +
          'spinner instead of the brand mark.', e.message);
        this.brandMark = null;
      }
    }
  }
};
</script>

<style scoped>
.brand-mark-loading {
  position: fixed;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.loading-status {
  position: absolute;
  left: 24px;
  right: 24px;
  bottom: calc(32px + env(safe-area-inset-bottom));
  margin: 0;
  text-align: center;
}

.working-mark {
  width: 64px;
  height: 64px;
}

.brand-mark {
  width: 64px;
  height: 64px;
  object-fit: contain;
  animation: brand-pulse 1.6s ease-in-out infinite;
}

@keyframes brand-pulse {
  0%, 100% {
    opacity: 0.7;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.06);
  }
}

@media (prefers-reduced-motion: reduce) {
  .brand-mark {
    animation: none;
  }
}
</style>
