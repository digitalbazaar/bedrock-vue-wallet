/*!
 * Copyright (c) 2026 Digital Bazaar, Inc.
 */
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {configureRouter, routeGuards} from '../../lib/router.js';
import {session} from '@bedrock/web-session';
import {setProfiles} from '@bedrock/web-wallet';
import {takePendingDestination} from '../../lib/firstRun.js';

const INVITE_PATH = '/interaction-creators/invite-request';
const INVITE_FULL_PATH =
  `${INVITE_PATH}?request=https%3A%2F%2Fcoordinator.example%2Fi%2F1`;
const DESTINATION_KEY = 'bedrock-vue-wallet.pendingDestination';
const ACCOUNT = {id: 'urn:uuid:account'};

const inviteRoute = ({requiresProfile = true} = {}) => ({
  name: 'interaction-creator-invite-request',
  fullPath: INVITE_FULL_PATH,
  meta: {requiresProfile}
});

// resolves the paths the guards record, the way vue-router would
const resolvingRouter = {
  resolve: path => path.startsWith(INVITE_PATH) ?
    {name: 'interaction-creator-invite-request', matched: [{}]} :
    {matched: []}
};

const makeRouter = () => ({
  routes: [],
  guards: [],
  addRoute(route) {
    this.routes.push(route);
  },
  beforeEach(guard) {
    this.guards.push(guard);
  },
  afterEach() {}
});

describe('requireProfile', () => {
  beforeEach(() => {
    sessionStorage.clear();
    session.data = {account: ACCOUNT};
  });
  afterEach(() => {
    setProfiles();
    session.data = {};
  });

  it('is registered only when the app enables /welcome', async () => {
    const withWelcome = makeRouter();
    await configureRouter({
      router: withWelcome, features: {'/home': true, '/welcome': true}
    });
    const withoutWelcome = makeRouter();
    await configureRouter({router: withoutWelcome, features: {'/login': true}});

    expect(withWelcome.guards).toContain(routeGuards.requireProfile);
    expect(withoutWelcome.guards).not.toContain(routeGuards.requireProfile);
  });

  it('refuses a route that requires a profile when /welcome is absent',
    async () => {
      await expect(configureRouter({
        router: makeRouter(), features: {'/home': true}
      })).rejects.toThrow('"/welcome" feature must be enabled');
    });

  it('sends an account with no profile to /welcome and records where it ' +
    'was going', async () => {
    setProfiles(async () => []);

    const result = await routeGuards.requireProfile(inviteRoute());

    expect(result).toEqual({name: 'welcome'});
    expect(sessionStorage.getItem(DESTINATION_KEY)).toBe(INVITE_FULL_PATH);
  });

  it.each([
    {when: 'the account has a profile', requiresProfile: true,
      profiles: [{id: 'urn:uuid:profile'}], account: ACCOUNT},
    {when: 'the route does not require one', requiresProfile: false,
      profiles: [], account: ACCOUNT},
    {when: 'nobody is signed in', requiresProfile: true,
      profiles: [], account: undefined}
  ])('lets the navigation through when $when', async ({
    requiresProfile, profiles, account
  }) => {
    setProfiles(async () => profiles);
    session.data = {account};

    const result = await routeGuards.requireProfile(
      inviteRoute({requiresProfile}));

    expect(result).toBeUndefined();
    expect(sessionStorage.getItem(DESTINATION_KEY)).toBeNull();
  });
});

describe('the pending destination across the login bounce', () => {
  beforeEach(() => {
    sessionStorage.clear();
    session.data = {};
  });

  it('goes to /login with no query and keeps the destination in session ' +
    'storage', async () => {
    const result = await routeGuards.requireLogin(inviteRoute());

    expect(result).toEqual({name: 'login'});
    expect(sessionStorage.getItem(DESTINATION_KEY)).toBe(INVITE_FULL_PATH);
  });

  it('hands the destination back once after login, then forgets it',
    async () => {
      await routeGuards.requireLogin(inviteRoute());

      expect(takePendingDestination({router: resolvingRouter}))
        .toBe(INVITE_FULL_PATH);
      expect(takePendingDestination({router: resolvingRouter})).toBeNull();
    });

  it('lets a signed-in holder through without recording anything',
    async () => {
      session.data = {account: ACCOUNT};

      const result = await routeGuards.requireLogin(inviteRoute());

      expect(result).toBeUndefined();
      expect(sessionStorage.getItem(DESTINATION_KEY)).toBeNull();
    });
});
