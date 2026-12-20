/**
 * Mobile E2E — Profile journey (#1037, split by journey in #2075)
 *
 * Covers showing and leaving edit mode, and saving an update that exits edit
 * mode. The signed-in user and the profile API are mocked.
 */
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/lib/api', () => ({
  userApi: {
    getProfile: jest.fn().mockResolvedValue({ ok: true, data: {} }),
    updateProfile: jest.fn().mockResolvedValue({ ok: true, data: {} }),
  },
}));

const ProfileScreen = require('../../src/screens/ProfileScreen').default;
const { useAuth } = require('../../src/context/AuthContext');
const { userApi } = require('../../src/lib/api');

const sampleUser = {
  id: 'u1',
  email: 'test@example.com',
  firstName: 'Test',
  lastName: 'User',
  role: 'user',
};

describe('E2E — Profile Screen navigation (#1037)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    (useAuth as jest.Mock).mockReturnValue({ user: sampleUser, logout: jest.fn() });
  });

  it('shows user info and allows entering and leaving edit mode', () => {
    const { getByTestId, queryByTestId } = render(<ProfileScreen />);

    expect(getByTestId('email-value').props.children).toBe('test@example.com');
    expect(queryByTestId('first-name-input')).toBeNull();

    fireEvent.press(getByTestId('edit-button'));
    expect(getByTestId('first-name-input')).toBeTruthy();

    fireEvent.press(getByTestId('cancel-button'));
    expect(queryByTestId('first-name-input')).toBeNull();
  });

  it('saves the updated profile and exits edit mode', async () => {
    userApi.updateProfile.mockResolvedValue({ ok: true, data: {} });
    const { getByTestId, queryByTestId } = render(<ProfileScreen />);

    fireEvent.press(getByTestId('edit-button'));
    fireEvent.changeText(getByTestId('first-name-input'), 'Updated');

    await act(async () => {
      fireEvent.press(getByTestId('save-button'));
    });

    await waitFor(() => expect(queryByTestId('first-name-input')).toBeNull());
    expect(userApi.updateProfile).toHaveBeenCalled();
  });
});
