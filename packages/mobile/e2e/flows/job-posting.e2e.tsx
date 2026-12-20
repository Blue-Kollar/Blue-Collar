/**
 * Mobile E2E — Job posting journey (#1039 / #1037, split by journey in #2075)
 *
 * Covers the fill → submit → success path, and the validation path that must
 * not send a request when required fields are empty. The API is mocked; no
 * network is used.
 */
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

jest.mock('@/lib/api', () => ({
  contactRequestsApi: {
    create: jest.fn().mockResolvedValue({ ok: true, data: { id: 'req-001' } }),
  },
}));

const JobPostingScreen = require('../../src/screens/JobPostingScreen').default;
const { contactRequestsApi } = require('../../src/lib/api');

describe('E2E — Job Posting Screen flow (#1039 / #1037)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  it('fills the form, submits, and reaches the success state', async () => {
    contactRequestsApi.create.mockResolvedValue({ ok: true, data: { id: 'req-e2e-001' } });
    const onSuccess = jest.fn();

    const { getByTestId } = render(
      <JobPostingScreen initialWorkerId="worker-xyz" onSuccess={onSuccess} />,
    );

    fireEvent.changeText(
      getByTestId('message-input'),
      'Install solar panels on a three-bedroom house with all required permits',
    );
    fireEvent.changeText(getByTestId('preferred-date-input'), '2026-09-01');

    await act(async () => {
      fireEvent.press(getByTestId('submit-button'));
    });

    await waitFor(() => expect(getByTestId('success-screen')).toBeTruthy());
    expect(onSuccess).toHaveBeenCalledWith('req-e2e-001');
  });

  it('blocks submission and reports the required fields when empty', async () => {
    const { getByTestId } = render(<JobPostingScreen />);

    await act(async () => {
      fireEvent.press(getByTestId('submit-button'));
    });

    expect(getByTestId('worker-id-error')).toBeTruthy();
    expect(getByTestId('message-error').props.children).toBe('Message is required');
    expect(contactRequestsApi.create).not.toHaveBeenCalled();
  });
});
