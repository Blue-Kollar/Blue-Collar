/**
 * Behavioural tests for the global app store (`src/store/index.ts`).
 *
 * Tests only. Pins the public contract that a split into domain slices must
 * preserve: each slice's actions and selectors, the initial states, the
 * store-wide reset, and the persisted subset.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  useAppStore,
  resetAppStore,
  createAuthSlice,
  createWalletSlice,
  createNotificationsSlice,
  createUIPreferencesSlice,
  initialAuthState,
  initialWalletState,
  initialNotificationsState,
  initialUIPreferencesState,
  getAppState,
  setAppState,
} from '@/store';

const user = { id: 'u1', email: 'a@example.test', name: 'Ada', role: 'member' as const };

beforeEach(() => {
  localStorage.clear();
  resetAppStore();
});

describe('auth slice', () => {
  it('starts from the documented initial state', () => {
    const { user: u, session, status, error } = getAppState();
    expect(u).toBeNull();
    expect(session).toEqual({ token: null, expiresAt: null });
    expect(status).toBe(initialAuthState.status);
    expect(error).toBeNull();
  });

  it('login stores user and session and marks the status authenticated', () => {
    getAppState().login(user, { token: 't', expiresAt: 123 });
    const s = getAppState();
    expect(s.user).toEqual(user);
    expect(s.session).toEqual({ token: 't', expiresAt: 123 });
    expect(s.status).toBe('authenticated');
    expect(s.error).toBeNull();
  });

  it('logout clears user and session and marks the status unauthenticated', () => {
    getAppState().login(user, { token: 't', expiresAt: 123 });
    getAppState().logout();
    const s = getAppState();
    expect(s.user).toBeNull();
    expect(s.session).toEqual({ token: null, expiresAt: null });
    expect(s.status).toBe('unauthenticated');
  });

  it('setSession merges a partial session without dropping other fields', () => {
    getAppState().setSession({ token: 'a', expiresAt: 1 });
    getAppState().setSession({ token: 'b' });
    expect(getAppState().session).toEqual({ token: 'b', expiresAt: 1 });
  });

  it('setError and setStatus update their own fields only', () => {
    getAppState().setStatus('loading');
    getAppState().setError('nope');
    const s = getAppState();
    expect(s.status).toBe('loading');
    expect(s.error).toBe('nope');
    expect(s.user).toBeNull();
  });
});

describe('wallet slice', () => {
  it('starts disconnected with the documented initial state', () => {
    const s = getAppState();
    expect(s.address).toBe(initialWalletState.address);
    expect(s.connected).toBe(false);
    expect(s.connecting).toBe(false);
  });

  it('connect sets address and chain and marks connected', () => {
    getAppState().connect('GADDR', 1);
    const s = getAppState();
    expect(s.address).toBe('GADDR');
    expect(s.chainId).toBe(1);
    expect(s.connected).toBe(true);
  });

  it('disconnect clears address, balance and connected flag', () => {
    getAppState().connect('GADDR', 1);
    getAppState().setBalance('10');
    getAppState().disconnect();
    const s = getAppState();
    expect(s.address).toBeNull();
    expect(s.balance).toBeNull();
    expect(s.connected).toBe(false);
  });
});

describe('notifications slice', () => {
  it('starts with no items', () => {
    expect(getAppState().items).toEqual(initialNotificationsState.items);
    expect(getAppState().items).toEqual([]);
  });

  it('addNotification appends an unread item with generated id and timestamp', () => {
    getAppState().addNotification({ type: 'info', message: 'hello' });
    const [item] = getAppState().items;
    expect(item).toBeDefined();
    expect(item.message).toBe('hello');
    expect(item.type).toBe('info');
    expect(item.read).toBe(false);
    expect(typeof item.id).toBe('string');
    expect(item.id.length).toBeGreaterThan(0);
    expect(typeof item.createdAt).toBe('number');
  });

  it('generates distinct ids for successive notifications', () => {
    getAppState().addNotification({ type: 'info', message: 'a' });
    getAppState().addNotification({ type: 'info', message: 'b' });
    const [a, b] = getAppState().items;
    expect(a.id).not.toBe(b.id);
  });
});

describe('ui preferences slice', () => {
  it('starts with the documented initial state', () => {
    const s = getAppState();
    expect(s.theme).toBe(initialUIPreferencesState.theme);
    expect(s.sidebarCollapsed).toBe(initialUIPreferencesState.sidebarCollapsed);
    expect(s.language).toBe(initialUIPreferencesState.language);
    expect(s.reducedMotion).toBe(initialUIPreferencesState.reducedMotion);
  });

  it('setTheme updates only the theme', () => {
    const before = getAppState().language;
    getAppState().setTheme('dark');
    expect(getAppState().theme).toBe('dark');
    expect(getAppState().language).toBe(before);
  });
});

describe('store-wide reset', () => {
  it('resetAppStore restores every slice to its initial state', () => {
    getAppState().login(user, { token: 't', expiresAt: 1 });
    getAppState().connect('GADDR', 1);
    getAppState().addNotification({ type: 'warning', message: 'x' });
    getAppState().setTheme('dark');

    resetAppStore();

    const s = getAppState();
    expect(s.user).toBeNull();
    expect(s.connected).toBe(false);
    expect(s.items).toEqual([]);
    expect(s.theme).toBe(initialUIPreferencesState.theme);
  });
});

describe('slice factories and store plumbing', () => {
  it('each slice factory builds its own actions against a set function', () => {
    let state: Record<string, unknown> = {};
    const set = (partial: unknown) => {
      const patch =
        typeof partial === 'function' ? (partial as (s: unknown) => unknown)(state) : partial;
      state = { ...state, ...(patch as object) };
    };
    const auth = createAuthSlice(set as never);
    const wallet = createWalletSlice(set as never);
    const notifications = createNotificationsSlice(set as never);
    const ui = createUIPreferencesSlice(set as never);

    expect(auth.status).toBe(initialAuthState.status);
    expect(wallet.connected).toBe(false);
    expect(notifications.items).toEqual([]);
    expect(ui.theme).toBe(initialUIPreferencesState.theme);

    auth.setStatus('idle');
    expect(state.status).toBe('idle');
  });

  it('setAppState and the store hook share one state', () => {
    setAppState({ theme: 'light' });
    expect(useAppStore.getState().theme).toBe('light');
  });

  it('persists only the allow-listed fields to localStorage', () => {
    getAppState().login(user, { token: 't', expiresAt: 9 });
    getAppState().addNotification({ type: 'info', message: 'not persisted' });
    const raw = localStorage.getItem('blue-collar-app-store');
    expect(raw).not.toBeNull();
    const persisted = JSON.parse(raw as string).state as Record<string, unknown>;
    expect(persisted).toHaveProperty('user');
    expect(persisted).toHaveProperty('session');
    expect(persisted).not.toHaveProperty('items');
    expect(persisted).not.toHaveProperty('address');
  });
});
