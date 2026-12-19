/**
 * Mobile E2E — App lock → unlock journey (#1037, split by journey in #2075)
 *
 * Covers biometric unlock on mount, the failure path with retry, and the
 * retry path succeeding. The biometric provider is replaced per test so the
 * flow is deterministic and needs no device.
 */
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';

jest.mock('@/cache', () => ({
  useStaleWhileRevalidate: jest.fn(),
  cacheStore: { setNetworkState: jest.fn(), isOffline: jest.fn().mockReturnValue(false) },
  prefetchAndCache: jest.fn(),
}));

const { AppLockScreen } = require('../../src/screens/AppLockScreen');
const { BiometricAuth } = require('../../src/auth/biometric-auth');

describe('E2E — AppLock → Unlock flow (#1037)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('auto-attempts biometric unlock on mount', async () => {
    BiometricAuth.authenticate = jest.fn().mockResolvedValue({ success: true });
    const onUnlock = jest.fn();

    render(<AppLockScreen onUnlock={onUnlock} onLogout={jest.fn()} />);

    await waitFor(() => expect(onUnlock).toHaveBeenCalledTimes(1));
  });

  it('shows the error and a retry action after a failed biometric check', async () => {
    BiometricAuth.authenticate = jest.fn().mockResolvedValue({
      success: false,
      error: 'Biometric mismatch',
    });

    const { findByText } = render(<AppLockScreen onUnlock={jest.fn()} onLogout={jest.fn()} />);

    expect(await findByText('Biometric mismatch')).toBeTruthy();
    expect(await findByText('Try Again')).toBeTruthy();
  });

  it('retry triggers a fresh attempt that unlocks on success', async () => {
    BiometricAuth.authenticate = jest
      .fn()
      .mockResolvedValueOnce({ success: false, error: 'Failed' })
      .mockResolvedValueOnce({ success: true });

    const onUnlock = jest.fn();
    const { findByText } = render(<AppLockScreen onUnlock={onUnlock} onLogout={jest.fn()} />);

    const retry = await findByText('Try Again');
    await act(async () => {
      fireEvent.press(retry);
    });

    await waitFor(() => expect(onUnlock).toHaveBeenCalledTimes(1));
    expect(BiometricAuth.authenticate).toHaveBeenCalledTimes(2);
  });
});
