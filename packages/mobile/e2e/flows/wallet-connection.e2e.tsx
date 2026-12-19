/**
 * Mobile E2E — Wallet connection journey (#1038 / #1037, split by journey in #2075)
 *
 * Covers connect → show public key → disconnect, and the failure path where
 * the user cancels: the error is shown and retry returns to the disconnected
 * state. The wallet provider is injected, so no real wallet is touched.
 */
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

const WalletConnectionScreen = require('../../src/screens/WalletConnectionScreen').default;

const SEEDED_PUBLIC_KEY = 'GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37';

describe('E2E — Wallet Connection Screen flow (#1038 / #1037)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  it('connects, shows the public key, and disconnects after confirmation', async () => {
    const provider = {
      requestAccess: jest.fn().mockResolvedValue({ publicKey: SEEDED_PUBLIC_KEY }),
      disconnect: jest.fn().mockResolvedValue(undefined),
      getPublicKey: jest.fn().mockResolvedValue(SEEDED_PUBLIC_KEY),
    };
    const onConnected = jest.fn();

    const { getByTestId } = render(
      <WalletConnectionScreen walletProvider={provider} onConnected={onConnected} />,
    );

    await act(async () => {
      fireEvent.press(getByTestId('connect-button'));
    });

    await waitFor(() => expect(getByTestId('public-key-card')).toBeTruthy());
    expect(onConnected).toHaveBeenCalledWith(SEEDED_PUBLIC_KEY);

    fireEvent.press(getByTestId('disconnect-button'));
    expect(Alert.alert).toHaveBeenCalled();
  });

  it('shows the error on rejection and retry returns to the disconnected state', async () => {
    const provider = {
      requestAccess: jest.fn().mockRejectedValue(new Error('User cancelled')),
      disconnect: jest.fn(),
      getPublicKey: jest.fn().mockResolvedValue(null),
    };

    const { getByTestId, queryByTestId } = render(
      <WalletConnectionScreen walletProvider={provider} />,
    );

    await act(async () => {
      fireEvent.press(getByTestId('connect-button'));
    });

    await waitFor(() => expect(getByTestId('error-card')).toBeTruthy());
    expect(getByTestId('error-message').props.children).toBe('User cancelled');

    fireEvent.press(getByTestId('retry-button'));

    expect(queryByTestId('error-card')).toBeNull();
    expect(getByTestId('connect-button')).toBeTruthy();
  });
});
