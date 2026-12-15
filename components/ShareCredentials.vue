<template>
  <div>
    <q-inner-loading
      :showing="loading">
      <q-spinner-tail
        size="5em"
        color="primary" />
    </q-inner-loading>
    <q-page
      v-if="!loading"
      :class="$q.screen.lt.sm ? classObject :
        classObject + ' q-my-md'"
      style="max-width: 600px; border: 1px solid rgba(157, 157, 157, 0.75)">
      <div
        class="q-px-lg q-pb-md"
        style="overflow: auto"
        :style="$q.screen.lt.sm ? 'max-height: calc(100% - 67px)' :
          'max-height: calc(100vh - 102px)'">
        <div
          v-if="!accountHasOnlyOneProfile"
          class="full-width">
          <!-- FIXME: move profile chooser to parent page -->
          <profile-chooser
            :loading="profilesUpdating"
            :profiles="profiles"
            :selected="selectedProfile"
            @select="selectedProfileId = $event.profile" />
        </div>
        <div
          class="full-width"
          style="min-height: 75px; max-width: 450px">
          <q-select
            v-model="selectedAuthnOption"
            dense
            filled
            label="Select an authentication option"
            stack-label
            :options="authnOptions"
            :disable="loading"
            class="s-authn-select text-subtitle1">
            <template #prepend>
              <q-icon
                v-if="loading"
                name="fas fa-circle-notch fa-spin" />
            </template>
            <template
              v-if="selectedAuthnOption"
              #selected>
              <q-item
                class="q-pl-none q-pt-sm q-pb-xs q-pr-sm row"
                style="min-height: 24px; max-width: 400px">
                <q-item-section>
                  <q-item-label
                    lines="1">
                    {{selectedAuthnOption.label}}
                  </q-item-label>
                  <q-item-label
                    v-if="selectedAuthnOption.value.value.id"
                    caption
                    lines="1"
                    style="max-width: 350px">
                    {{selectedAuthnOption.value.value.id}}
                  </q-item-label>
                </q-item-section>
              </q-item>
            </template>
          </q-select>
        </div>
        <share-review
          :authentication="headerType === 'authentication'"
          :capabilities="capabilityQuery"
          :credentials="displayableCredentials"
          :loading="loading || !selectedProfile"
          :request-origin="requestOrigin"
          :style="$q.screen.lt.sm ?
            'border-bottom: 1px solid rgba(157, 157, 157, 0.75)' : ''">
          <template #credentials-display="displayProps">
            <credentials-list
              :compact="true"
              :selectable="true"
              :selected-credentials="selectedCredentials"
              :credentials="displayProps.credentials"
              @select-credentials="selectCredentials" />
          </template>
        </share-review>
        <!-- requested credentials the wallet can obtain from a provider -->
        <div
          v-for="{query, type, provider} in providers"
          :key="type"
          class="q-mt-md">
          <p
            v-if="query.credentialQuery?.reason"
            class="text-body2">
            {{query.credentialQuery.reason}}
          </p>
          <q-btn
            no-caps
            color="primary"
            :label="provider.label"
            :disable="loading"
            @click="obtain({query, provider})" />
        </div>
      </div>
      <div
        class="self-end row justify-between q-py-md q-px-lg"
        :style="$q.screen.lt.sm ? 'position: fixed' : 'position: sticky'"
        style="max-width: 600px">
        <q-btn
          class="q-mr-sm g-button bg-white"
          no-caps
          outline
          color="primary"
          label="Cancel"
          :disable="loading"
          @click="cancel()" />
        <q-btn
          class="g-button"
          no-caps
          color="primary"
          :disable="
            loading || (emptyResponse && headerType !== 'authentication')
          "
          :loading="loading"
          :label="headerType === 'authentication' ? 'Authenticate' : 'Share'"
          @click="share()" />
      </div>
    </q-page>
  </div>
</template>

<script>
/*!
 * Copyright (c) 2015-2026 Digital Bazaar, Inc.
 */
import {computed, ref, toRaw, toRef} from 'vue';
import {
  getCredentialStore, helpers, presentations, profileManager
} from '@bedrock/web-wallet';
import {computedAsync} from '@vueuse/core';
import CredentialsList from './CredentialsList.vue';
import {Notify} from 'quasar';
import ProfileChooser from './ProfileChooser.vue';
import ShareReview from './ShareReview.vue';

const {createCapabilities} = helpers;

const VC_V1_CONTEXT_URL = 'https://www.w3.org/2018/credentials/v1';
const VC_V2_CONTEXT_URL = 'https://www.w3.org/ns/credentials/v2';

/**
 * This component is generally rendered inside a CHAPI window. It is used
 * to select credentials/capabilities to share with a relying party.
 */
export default {
  name: 'ShareCredentials',
  components: {
    CredentialsList,
    ProfileChooser,
    ShareReview
  },
  props: {
    requestOrigin: {
      type: String,
      required: true
    },
    verifiablePresentationRequest: {
      type: [Object, Array],
      required: true
    }
  },
  emits: ['share', 'cancel', 'obtain'],
  setup(props) {
    const profilesUpdating = ref(true);
    const profiles = computedAsync(async () => {
      try {
        // FIXME: `useCache: true` is problematic when user is registered JIT
        return await profileManager.getProfiles({useCache: true});
      } catch(e) {
        // TODO: Properly handle error. Retry fetching profiles or set a flag
        // that notifies wallet account holder that they cannot continue.
        console.error(e);
      }
      return [];
    }, [], profilesUpdating);

    const verifiablePresentationRequest = toRef(
      props, 'verifiablePresentationRequest');

    const selectedProfileId = ref();

    const selectedProfile = computed(() => {
      if(!profiles.value) {
        return undefined;
      }
      if(selectedProfileId.value === undefined) {
        // default to first profile, ok to be undefined if zero profiles
        return profiles.value[0];
      }
      return profiles.value.find(p => p.id === selectedProfileId.value);
    });

    const accountHasOnlyOneProfile = computed(
      () => profiles.value.length === 1);

    const displayableCredentials = ref([]);
    const selectedCredentials = ref([]);
    // providers for requested credentials that nothing matched
    const providers = ref([]);

    const verifiableCredentialUpdating = ref(true);
    const credentialRecords = computedAsync(async () => {
      if(!(verifiablePresentationRequest.value && selectedProfile.value)) {
        return [];
      }
      const {id: profileId} = selectedProfile.value;

      // FIXME: event should be emitted to deal with the query at the page;
      // query and store should all be engaged with at page level

      // get credential store for selected profile
      const credentialStore = await getCredentialStore({
        // FIXME: determine how password will be provided / set; currently
        // set to `profileId`
        // FIXME: this code shouldn't be called in a component anyway
        profileId, password: profileId
      });

      // match VPR against credential store
      let records = [];
      try {
        const matches = await presentations.match({
          requestOrigin: toRaw(props.requestOrigin),
          verifiablePresentationRequest: toRaw(
            verifiablePresentationRequest.value),
          credentialStore
        });
        providers.value = presentations.findCredentialProviders({
          matchResult: matches
        });
        // FIXME: render matches directly instead of using records and hacky
        // record overrides; it would improve the UI (e.g., show information
        // that users need to identify VCs that won't be shared but clearly
        // mark it as not to be shared)
        records = matches.flat.map(match => {
          if(match.derived?.length > 0) {
            // FIXME: temporary measure to replace content with derived VC,
            // and meta.envelope with derived envelope; instead UI should
            // receive a datastructure with all of the options and enable the
            // user to make a decision with `derived` as the default; also
            // needs to handle different envelope formats and derivations
            const meta = {...match.record.meta};
            if(match.derived[0].derivedEnvelope) {
              meta.envelope = match.derived[0].derivedEnvelope;
            }
            return {
              ...match.record,
              content: match.derived[0].derivedCredential,
              meta
            };
          }
          return match.record;
        });
      } catch(error) {
        console.log('Error trying to process query: ', {error});
      }

      // FIXME: handle duplicate VC IDs (multiple derived VCs with the same
      // VC `id` could have been generated based on different queries)

      // creates container credentials for display only
      const displayContainers = await createContainers({records});
      displayableCredentials.value = displayContainers;
      selectedCredentials.value = displayContainers.map(r => r.meta.id);
      return records;
    }, [], verifiableCredentialUpdating);

    const sharing = ref(false);
    const obtaining = ref(false);

    const loading = computed(() =>
      verifiableCredentialUpdating.value ||
      profilesUpdating.value ||
      sharing.value ||
      obtaining.value);

    const selectedAuthnOption = ref(null);

    // FIXME: compute `authnOptions` in parent page and pass in for selection
    const authnOptions = computedAsync(async () => {
      // get `authnOptions` for profile and available confidence methods
      const params = {
        verifiablePresentationRequest: toRaw(
          verifiablePresentationRequest.value)
      };
      if(selectedProfile.value) {
        params.profileId = selectedProfile.value.id;
      }
      const confidenceMethodMap = new Map();
      for(const record of credentialRecords.value) {
        const {content: credential, meta} = record;
        if(meta.confidenceMethods) {
          for(const confidenceMethod of meta.confidenceMethods) {
            if(confidenceMethodMap.has(confidenceMethod.id)) {
              continue;
            }
            confidenceMethodMap.set(confidenceMethod.id, {
              forCredential: credential.name ?? credential.type?.[1] ??
                credential.id ?? meta.credentialId,
              ...confidenceMethod
            });
          }
        }
      }
      params.confidenceMethods = [...confidenceMethodMap.values()];
      const {
        authnOptions: authnOptionValues
      } = await presentations.getCompatibleAuthnOptions(params);

      // order results by most relevant => least privacy preserving
      authnOptionValues.sort((a, b) => {
        if(a.type === b.type) {
          // equivalent IDs and non-null IDs are equal for the same type
          if(a.value?.id === b.value?.id ||
            a.value?.id !== null && b.value?.id !== null) {
            return 0;
          }
          // choose a `null` ID as less relevant and order it later because it
          // creates a "new" choice
          return a.value?.id === null ? 1 : -1;
        }

        // treat profile types as later
        if(a.type === 'Profile') {
          return 1;
        }
        if(b.type === 'Profile') {
          return -1;
        }

        // no other differences
        return 0;
      });

      // create authn options w/labels for values
      const result = authnOptionValues.map(authnOption => {
        let label;
        if(authnOption.type === 'Profile') {
          label = 'Use my profile identifier';
        } else if(authnOption.type === 'ConfidenceMethod') {
          const forCredential = authnOption.value.forCredential;
          if(forCredential) {
            label = `Use a confidence method for credential "${forCredential}"`;
          } else {
            label = 'Create a new confidence method';
          }
        } else {
          label = undefined;
        }
        return {label, value: authnOption};
      }).filter(authnOption => authnOption.label !== undefined);

      if(result.length === 0) {
        // FIXME: if authn requested and no authn options, display error
        throw new Error('No acceptable authentication options.');
      }

      // set default selection whenever options are recomputed
      selectedAuthnOption.value = result[0];

      return result;
    });

    return {
      authnOptions,
      credentialRecords,
      displayableCredentials,
      selectedAuthnOption,
      selectedCredentials,
      loading,
      profiles,
      profilesUpdating,
      selectedProfile,
      selectedProfileId,
      accountHasOnlyOneProfile,
      obtaining,
      providers,
      sharing
    };
  },
  computed: {
    classObject() {
      return this.selectedProfile ? ['s-page'] : ['s-page-full'];
    },
    // FIXME: This needs to be removed in favor of actually checking a response
    // from a vp-request. The current implementation will say we have an empty
    // response in the case of DIDAuthentication which is okay. There may be
    // other vp-reqs that don't require vcs or zcaps to be successful.
    emptyResponse() {
      const rawRecords = toRaw(this.credentialRecords);
      const vcs = rawRecords.map(r => r.content);
      const zcaps = this.capabilityQuery;
      const response = [...vcs, ...zcaps];
      return response.length === 0;
    },
    // FIXME: button label determined by headerType; consider moving buttons
    // elsewhere / using `continue` and `finish` language
    headerType() {
      const type = this.verifiablePresentationRequest?.query?.type;
      return (type === 'DIDAuthentication' || type === 'DIDAuth') ?
        'authentication' : 'query';
    },
    capabilityQuery() {
      return this.ocapQuery.capabilityQuery || [];
    },
    ocapQuery() {
      const type = 'OcapLdQuery';
      const query = this.verifiablePresentationRequest?.query;
      if(!query) {
        return {};
      }
      if(Array.isArray(query)) {
        // FIXME: This does not support multiple ocap-ld queries
        const [ocapQuery] = query.filter(q => q.type === type);
        if(!ocapQuery) {
          return {};
        }
        return ocapQuery;
      }
      return query.type === type ? query : {};
    }
  },
  methods: {
    async generateCapabilities() {
      if(!(this.capabilityQuery && this.selectedProfile)) {
        return [];
      }
      const profileId = this.selectedProfile.id;
      return [].concat(...await Promise.all(this.capabilityQuery.map(
        async request => createCapabilities({profileId, request}))));
    },
    selectCredentials({selections}) {
      this.selectedCredentials = [...selections];
    },
    async share() {
      this.sharing = true;
      try {
        // TODO: implement
        const presentation = {
          '@context': [VC_V2_CONTEXT_URL],
          type: ['VerifiablePresentation']
        };
        const rawRecords = toRaw(this.credentialRecords);
        if(rawRecords.length > 0) {
          const selections = toRaw(this.selectedCredentials);
          // only send the VCs selected
          presentation.verifiableCredential = rawRecords
            .filter(r => selections.includes(r.meta.id))
            .map(r => {
              // FIXME: support selection of the VC proof vs. envelope based
              // on VPR `acceptedCryptosuites`; current state is either/or
              let credential = r.content;
              // if there is no `proof` on the credential and it has an
              // associated enveloped credential, use that instead
              // FIXME: note there is a hack elsewhere in this file that
              // ensures that the envelope is a derived envelope it will be
              // used here
              // FIXME: this is a hack while records passed directly, in the
              // future some other data structure expressing different
              // metadata and options (derived, full, envelope this/that, etc.)
              // per credential should be used instead
              if(!credential?.proof && r.meta.envelope.credential) {
                credential = r.meta.envelope.credential;
              }
              return credential;
            });
          if(!_includesVersion2Context(presentation.verifiableCredential)) {
            // for backwards compatibility, use VC 1.x context if no VC 2.0
            // VCs were selected
            presentation['@context'][0] = VC_V1_CONTEXT_URL;
          }
        }
        const capabilities = await this.generateCapabilities();
        // Presentations with out capabilities will result
        // in an empty array
        if(capabilities.length > 0) {
          addChapiType({presentation});
          presentation.capability = capabilities;
        }
        await this.$emitExtendable('share', {
          presentation,
          profileId: this.selectedProfile.id,
          authnOption: toRaw(this.selectedAuthnOption).value,
          verifiablePresentationRequest: toRaw(
            this.verifiablePresentationRequest)
        });
      } catch(error) {
        console.log('Error trying to share credentials: ', {error});
      } finally {
        this.sharing = false;
      }
    },
    async cancel() {
      await this.$emitExtendable('cancel');
    },
    // asks the provider where to get the credential; the page runs that
    // interaction and comes back here
    async obtain({query, provider}) {
      this.obtaining = true;
      try {
        const {id: profileId} = this.selectedProfile;
        const credentialStore = await getCredentialStore({
          // FIXME: same password placeholder as the match above
          profileId, password: profileId
        });
        const interactionUrl = await provider.getInteractionUrl({
          verifiablePresentationRequest: toRaw(
            this.verifiablePresentationRequest),
          query: toRaw(query),
          credentialStore,
          profileId
        });
        await this.$emitExtendable('obtain', {interactionUrl});
      } catch(error) {
        console.error('Could not obtain credential: ', error);
        Notify.create({type: 'negative', message: error.message});
      } finally {
        this.obtaining = false;
      }
    }
  }
};

function addChapiType({presentation}) {
  addChapiContext({presentation});
  if(!Array.isArray(presentation.type)) {
    presentation.type = [presentation.type];
  }
  presentation.type.push('ChapiPresentation');
}

function addChapiContext({presentation}) {
  if(!Array.isArray(presentation['@context'])) {
    presentation['@context'] = [presentation['@context']];
  }
  presentation['@context'].push('https://w3id.org/chapi/v1');
}

async function createContainers({credentialStore, records}) {
  // FIXME: change this; it is hacky -- build virtual VCs instead somehow
  const recordsClone = JSON.parse(JSON.stringify(records));
  const modifiedRecords = [];
  let containerCredential;
  for(const record of recordsClone) {
    const type = record.content.type;
    if(type.includes('OverAgeTokenCredential')) {
      if(!containerCredential) {
        ({content: containerCredential} = await credentialStore.local.get({
          id: record.meta.bundledBy[0]
        }));
      }
      record.content.name = 'Over Age Token Credential';
      record.content.description =
        'This credential can be used to prove that you are over ' +
        'a particular age.';
      record.content.issuer = containerCredential.issuer;
      modifiedRecords.push(record);
      continue;
    }
    modifiedRecords.push(record);
  }
  return modifiedRecords;
}

function _includesVersion2Context(credentials) {
  return credentials.some(({'@context': ctx}) => ctx === VC_V2_CONTEXT_URL ||
    (Array.isArray(ctx) && ctx[0] === VC_V2_CONTEXT_URL));
}
</script>

<style lang="scss" scoped>
$breakpoint-sm: 502px;
$breakpoint-xs: 320px;

@mixin mobile {
  @media (min-width: #{$breakpoint-xs}) and (max-width: #{$breakpoint-sm}) {
    @content;
  }
}

.self-end {
  width: 100%;
  bottom: 0;
  left: 0;
  background-color: #f9f9f9;
  padding: 16px 48px;
  border-top: 1px solid rgba(157, 157, 157, 0.75);
}

.g-button {
  width: calc(50% - 8px)
}

.s-page {
  min-height: auto !important;
  background: #fff !important;

  @include mobile {
    padding: 0;
    height: 100vh;
  }
}

.s-page-full {
  min-height: auto !important;
  background: #fff !important;
  height: 100vh;

  @include mobile {
    padding: 0;
    height: 100vh;
  }
}

.s-separator {
  background: rgba(157, 157, 157, 0.75);
}

.s-authn-select {
  height: 46px;
  min-width: 250px;
  width: 100%;
}
</style>
