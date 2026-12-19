/**
 * Mobile E2E — Discovery screen states journey (#1037, split by journey in #2075)
 *
 * Covers worker cards when data is present, the loading indicator, the error
 * message with no cache, and the cache/refreshing indicators for stale data.
 * Network and cache are replaced with deterministic hook results.
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

jest.mock('@/cache', () => ({
  useStaleWhileRevalidate: jest.fn(),
  cacheStore: { setNetworkState: jest.fn(), isOffline: jest.fn().mockReturnValue(false) },
  prefetchAndCache: jest.fn(),
}));

jest.mock('@/lib/api', () => ({
  workersApi: { getAll: jest.fn().mockResolvedValue({ ok: true, data: [] }) },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  usePathname: () => '/',
  Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Stack: { Screen: () => null },
}));

const { useStaleWhileRevalidate } = require('../../src/cache');
const DiscoveryScreen = require('../../src/app/(tabs)/index').default;

const sampleWorkers = [
  {
    id: 'w1',
    name: 'Alice Smith',
    category: 'Plumber',
    location: 'Lagos',
    rating: 4.5,
    reviewCount: 10,
  },
  {
    id: 'w2',
    name: 'Bob Jones',
    category: 'Electrician',
    location: 'Abuja',
    rating: 4.8,
    reviewCount: 22,
  },
];

/** Stub the cached-query hook with a fixed snapshot for this test. */
function stubQuery(snapshot: Record<string, unknown>) {
  (useStaleWhileRevalidate as jest.Mock).mockReturnValue({
    data: null,
    isLoading: false,
    isFromCache: false,
    isRefreshing: false,
    isError: false,
    error: null,
    ...snapshot,
  });
}

describe('E2E — Discovery Screen states (#1037)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders worker cards when data is available', async () => {
    stubQuery({ data: sampleWorkers });

    const { getByText } = render(<DiscoveryScreen />);

    await waitFor(() => {
      expect(getByText('Alice Smith')).toBeTruthy();
      expect(getByText('Bob Jones')).toBeTruthy();
    });
  });

  it('shows the loading indicator before data arrives', () => {
    stubQuery({ isLoading: true });

    const { UNSAFE_getByType } = render(<DiscoveryScreen />);
    const { ActivityIndicator } = require('react-native');

    expect(UNSAFE_getByType(ActivityIndicator)).toBeTruthy();
  });

  it('shows the error message when the fetch fails and nothing is cached', () => {
    stubQuery({ isError: true, error: new Error('Network unavailable') });

    const { getByText } = render(<DiscoveryScreen />);

    expect(getByText(/Network unavailable/)).toBeTruthy();
  });

  it('shows the cache indicator when serving stale data', () => {
    stubQuery({ data: sampleWorkers, isFromCache: true });

    const { getByText } = render(<DiscoveryScreen />);

    expect(getByText(/From cache/i)).toBeTruthy();
  });

  it('shows "Updating…" while stale data is being refreshed', () => {
    stubQuery({ data: sampleWorkers, isFromCache: true, isRefreshing: true });

    const { getByText } = render(<DiscoveryScreen />);

    expect(getByText(/Updating/i)).toBeTruthy();
  });
});
