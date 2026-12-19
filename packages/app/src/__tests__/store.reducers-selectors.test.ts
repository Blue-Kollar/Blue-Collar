/**
 * store.reducers-selectors.test.ts — coverage for the remaining reducers,
 * selector hooks, non-hook accessors and persisted-state rehydration in
 * `src/store/index.ts` (issue #2070).
 *
 * Complements store.slices.test.ts, which pins the main slice contract. Every
 * test here runs against the real Zustand store with localStorage (jsdom), and
 * selector hooks are exercised through renderHook so they re-render as the
 * store changes. No timers or network.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useAppStore,
  resetAppStore,
  getAppState,
  setAppState,
  subscribeToAppStore,
  useAuth,
  useUser,
  useSession,
  useAuthStatus,
  useIsAuthenticated,
  useAuthActions,
  useWallet,
  useWalletAddress,
  useWalletChainId,
  useWalletBalance,
  useIsWalletConnected,
  useWalletActions,
  useNotifications,
  useUnreadNotificationCount,
  useNotificationActions,
  useUIPreferences,
  useTheme,
  useSidebarCollapsed,
  useLanguage,
  useReducedMotion,
  useUIPreferencesActions,
} from '@/store';

const STORAGE_KEY = 'blue-collar-app-store';
const user = { id: 'u1', email: 'ada@example.test', name: 'Ada', role: 'member' as const };
const session = { token: 'tok-1', expiresAt: 1_900_000_000 };

beforeEach(() => {
  localStorage.clear();
  resetAppStore();
});

// ── Remaining reducers ───────────────────────────────────────────────────────

describe('auth reducers', () => {
  it('setUser stores or clears the user without touching the session', () => {
    getAppState().login(user, session);
    getAppState().setUser(null);

    expect(getAppState().user).toBeNull();
    expect(getAppState().session).toEqual(session);
  });

  it('logout clears the user and session and marks unauthenticated', () => {
    getAppState().login(user, session);
    getAppState().logout();

    expect(getAppState()).toMatchObject({
      user: null,
      session: { token: null, expiresAt: null },
      status: 'unauthenticated',
      error: null,
    });
  });

  it('login clears a previous error', () => {
    getAppState().setError('stale failure');
    getAppState().login(user, session);

    expect(getAppState().error).toBeNull();
    expect(getAppState().status).toBe('authenticated');
  });

  it('resetAuth returns the auth slice to its initial state', () => {
    getAppState().login(user, session);
    getAppState().resetAuth();

    expect(getAppState()).toMatchObject({
      user: null,
      session: { token: null, expiresAt: null },
      status: 'idle',
      error: null,
    });
  });
});

describe('wallet reducers', () => {
  it('setAddress, setChainId, setBalance and setConnecting each update one field', () => {
    getAppState().setAddress('GADDR');
    getAppState().setChainId(7);
    getAppState().setBalance('123.4500000');
    getAppState().setConnecting(true);

    expect(getAppState()).toMatchObject({
      address: 'GADDR',
      chainId: 7,
      balance: '123.4500000',
      connecting: true,
      connected: false,
    });
  });

  it('setError records a wallet error', () => {
    getAppState().setError('wallet locked');
    expect(getAppState().error).toBe('wallet locked');
  });

  it('connect clears connecting and any previous error', () => {
    getAppState().setConnecting(true);
    getAppState().setError('old');
    getAppState().connect('GADDR', 1);

    expect(getAppState()).toMatchObject({
      connected: true,
      connecting: false,
      error: null,
    });
  });

  it('resetWallet returns the wallet slice to its initial state', () => {
    getAppState().connect('GADDR', 1);
    getAppState().setBalance('10');
    getAppState().resetWallet();

    expect(getAppState()).toMatchObject({
      address: null,
      chainId: null,
      balance: null,
      connected: false,
    });
  });
});

describe('notification reducers', () => {
  it('markAsRead flips only the targeted item', () => {
    const a = getAppState().addNotification({ type: 'info', message: 'a' });
    const b = getAppState().addNotification({ type: 'info', message: 'b' });

    getAppState().markAsRead(a);

    const byId = Object.fromEntries(getAppState().items.map((n) => [n.id, n.read]));
    expect(byId[a]).toBe(true);
    expect(byId[b]).toBe(false);
  });

  it('markAllAsRead marks every item read', () => {
    getAppState().addNotification({ type: 'info', message: 'a' });
    getAppState().addNotification({ type: 'warning', message: 'b' });

    getAppState().markAllAsRead();

    expect(getAppState().items.every((n) => n.read)).toBe(true);
  });

  it('removeNotification drops only the given id', () => {
    const keep = getAppState().addNotification({ type: 'info', message: 'keep' });
    const drop = getAppState().addNotification({ type: 'error', message: 'drop' });

    getAppState().removeNotification(drop);

    expect(getAppState().items.map((n) => n.id)).toEqual([keep]);
  });

  it('clearNotifications empties the list', () => {
    getAppState().addNotification({ type: 'info', message: 'a' });
    getAppState().clearNotifications();

    expect(getAppState().items).toEqual([]);
  });

  it('addNotification honours caller-supplied id, createdAt and title', () => {
    const id = getAppState().addNotification({
      id: 'custom-1',
      createdAt: 1234,
      type: 'success',
      title: 'Saved',
      message: 'Profile saved',
    });

    expect(id).toBe('custom-1');
    expect(getAppState().items[0]).toEqual({
      id: 'custom-1',
      type: 'success',
      title: 'Saved',
      message: 'Profile saved',
      createdAt: 1234,
      read: false,
    });
  });

  it('resetNotifications clears notifications', () => {
    getAppState().addNotification({ type: 'info', message: 'a' });
    getAppState().resetNotifications();

    expect(getAppState().items).toEqual([]);
  });
});

describe('UI preference reducers', () => {
  it('toggleSidebar flips the collapsed flag', () => {
    getAppState().toggleSidebar();
    expect(getAppState().sidebarCollapsed).toBe(true);
    getAppState().toggleSidebar();
    expect(getAppState().sidebarCollapsed).toBe(false);
  });

  it('setSidebarCollapsed, setLanguage and setReducedMotion set their fields', () => {
    getAppState().setSidebarCollapsed(true);
    getAppState().setLanguage('pt');
    getAppState().setReducedMotion(true);

    expect(getAppState()).toMatchObject({
      sidebarCollapsed: true,
      language: 'pt',
      reducedMotion: true,
    });
  });

  it('resetUIPreferences restores the documented UI defaults', () => {
    getAppState().setTheme('dark');
    getAppState().setLanguage('fr');
    getAppState().resetUIPreferences();

    expect(getAppState()).toMatchObject({ theme: 'system', language: 'en' });
  });
});

// ── Selector hooks ───────────────────────────────────────────────────────────

describe('auth selector hooks', () => {
  it('expose the current auth values and re-render when they change', () => {
    const { result } = renderHook(() => ({
      user: useUser(),
      session: useSession(),
      status: useAuthStatus(),
      authed: useIsAuthenticated(),
    }));

    expect(result.current).toMatchObject({ user: null, status: 'idle', authed: false });

    act(() => getAppState().login(user, session));

    expect(result.current).toMatchObject({ user, session, status: 'authenticated', authed: true });
  });

  it('useIsAuthenticated requires both a user and the authenticated status', () => {
    act(() => getAppState().setStatus('authenticated'));
    const { result } = renderHook(() => useIsAuthenticated());

    expect(result.current).toBe(false);
  });

  it('useAuth returns the whole auth state', () => {
    const { result } = renderHook(() => useAuth());
    act(() => getAppState().login(user, session));

    expect(result.current.user).toEqual(user);
    expect(typeof result.current.logout).toBe('function');
  });

  it('useAuthActions exposes the auth action set', () => {
    const { result } = renderHook(() => useAuthActions());

    expect(Object.keys(result.current).sort()).toEqual([
      'login',
      'logout',
      'reset',
      'setError',
      'setSession',
      'setStatus',
      'setUser',
    ]);
    act(() => result.current.setUser(user));
    expect(getAppState().user).toEqual(user);
  });
});

describe('wallet selector hooks', () => {
  it('expose address, chain, balance and connection state', () => {
    const { result } = renderHook(() => ({
      address: useWalletAddress(),
      chainId: useWalletChainId(),
      balance: useWalletBalance(),
      connected: useIsWalletConnected(),
      wallet: useWallet(),
    }));

    act(() => {
      getAppState().connect('GADDR', 3);
      getAppState().setBalance('50');
    });

    expect(result.current).toMatchObject({
      address: 'GADDR',
      chainId: 3,
      balance: '50',
      connected: true,
    });
    expect(result.current.wallet.connected).toBe(true);
  });

  it('useWalletActions exposes the wallet action set', () => {
    const { result } = renderHook(() => useWalletActions());

    expect(Object.keys(result.current).sort()).toEqual([
      'connect',
      'disconnect',
      'reset',
      'setAddress',
      'setBalance',
      'setChainId',
      'setConnecting',
      'setError',
    ]);
    act(() => result.current.connect('GZ', 9));
    expect(getAppState()).toMatchObject({ address: 'GZ', chainId: 9, connected: true });
  });
});

describe('notification selector hooks', () => {
  it('useUnreadNotificationCount counts only unread items', () => {
    const { result } = renderHook(() => ({
      items: useNotifications(),
      unread: useUnreadNotificationCount(),
    }));

    act(() => {
      getAppState().addNotification({ type: 'info', message: 'a' });
      getAppState().addNotification({ type: 'info', message: 'b' });
    });
    expect(result.current.unread).toBe(2);
    expect(result.current.items).toHaveLength(2);

    act(() => getAppState().markAsRead(result.current.items[0]!.id));
    expect(result.current.unread).toBe(1);
  });

  it('useNotificationActions exposes the notification action set', () => {
    const { result } = renderHook(() => useNotificationActions());

    expect(Object.keys(result.current).sort()).toEqual([
      'addNotification',
      'clearNotifications',
      'markAllAsRead',
      'markAsRead',
      'removeNotification',
      'reset',
    ]);
    act(() => {
      result.current.addNotification({ type: 'error', message: 'boom' });
    });
    expect(getAppState().items).toHaveLength(1);
  });
});

describe('UI preference selector hooks', () => {
  it('expose each preference and re-render on change', () => {
    const { result } = renderHook(() => ({
      prefs: useUIPreferences(),
      theme: useTheme(),
      collapsed: useSidebarCollapsed(),
      language: useLanguage(),
      reducedMotion: useReducedMotion(),
    }));

    act(() => {
      getAppState().setTheme('light');
      getAppState().toggleSidebar();
      getAppState().setLanguage('es');
      getAppState().setReducedMotion(true);
    });

    expect(result.current).toMatchObject({
      theme: 'light',
      collapsed: true,
      language: 'es',
      reducedMotion: true,
    });
    expect(result.current.prefs.theme).toBe('light');
  });

  it('useUIPreferencesActions exposes the preference action set', () => {
    const { result } = renderHook(() => useUIPreferencesActions());

    expect(Object.keys(result.current).sort()).toEqual([
      'reset',
      'setLanguage',
      'setReducedMotion',
      'setSidebarCollapsed',
      'setTheme',
      'toggleSidebar',
    ]);
    act(() => result.current.setSidebarCollapsed(true));
    expect(getAppState().sidebarCollapsed).toBe(true);
  });
});

// ── Non-hook accessors ───────────────────────────────────────────────────────

describe('non-hook store accessors', () => {
  it('getAppState returns the live state snapshot', () => {
    getAppState().setLanguage('de');
    expect(getAppState().language).toBe('de');
  });

  it('setAppState merges a partial patch without replacing other slices', () => {
    setAppState({ theme: 'dark' });

    expect(getAppState().theme).toBe('dark');
    expect(getAppState().language).toBe('en');
  });

  it('subscribeToAppStore is notified on change and can be unsubscribed', () => {
    const seen: string[] = [];
    const unsubscribe = subscribeToAppStore((state) => {
      seen.push(state.language);
    });

    getAppState().setLanguage('it');
    unsubscribe();
    getAppState().setLanguage('ja');

    expect(seen).toEqual(['it']);
  });
});

// ── Persisted state rehydration ──────────────────────────────────────────────

describe('persisted state', () => {
  it('uses the documented storage key and has no versioned migration', () => {
    const options = useAppStore.persist.getOptions();

    expect(options.name).toBe(STORAGE_KEY);
    expect(options.version ?? 0).toBe(0);
    expect(options.migrate).toBeUndefined();
  });

  it('rehydrates allow-listed fields from a legacy, unversioned blob', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        state: { user, session, theme: 'dark', language: 'pt' },
        version: 0,
      }),
    );

    await useAppStore.persist.rehydrate();

    expect(getAppState()).toMatchObject({
      user,
      session,
      theme: 'dark',
      language: 'pt',
    });
  });

  it('keeps defaults for fields missing from an older blob', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { theme: 'light' }, version: 0 }));

    await useAppStore.persist.rehydrate();

    expect(getAppState()).toMatchObject({
      theme: 'light',
      user: null,
      session: { token: null, expiresAt: null },
      sidebarCollapsed: false,
      reducedMotion: false,
    });
  });

  it('does not write volatile slices (wallet, notifications) to storage', () => {
    getAppState().connect('GADDR', 1);
    getAppState().addNotification({ type: 'info', message: 'transient' });
    getAppState().setTheme('dark');

    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) as string).state as Record<
      string,
      unknown
    >;

    expect(Object.keys(persisted).sort()).toEqual([
      'language',
      'reducedMotion',
      'session',
      'sidebarCollapsed',
      'theme',
      'user',
    ]);
  });

  it('round-trips persisted preferences across a simulated reload', async () => {
    getAppState().login(user, session);
    getAppState().setReducedMotion(true);
    const saved = localStorage.getItem(STORAGE_KEY) as string;

    // Simulate a reload: clear in-memory state (which also rewrites storage),
    // restore the saved blob as a fresh page load would find it, then rehydrate.
    setAppState({ user: null, session: { token: null, expiresAt: null }, reducedMotion: false });
    localStorage.setItem(STORAGE_KEY, saved);
    await useAppStore.persist.rehydrate();

    expect(getAppState()).toMatchObject({ user, session, reducedMotion: true });
  });
});
