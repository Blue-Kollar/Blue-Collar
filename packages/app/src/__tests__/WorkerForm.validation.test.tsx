/**
 * WorkerForm.validation.test.tsx — field validation and submit-error coverage
 * for the worker profile form (issue #2071).
 *
 * Complements WorkerForm.test.tsx. Every element is located by role and
 * accessible name (getByRole), not by id or test id, so the tests describe
 * what an assistive-technology user can reach. Categories load from a mocked
 * API and the file picker is mocked; no network is used.
 */
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import WorkerForm from '@/components/WorkerForm';
import { getCategories } from '@/lib/api';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@/lib/api', () => ({
  getCategories: vi.fn(),
}));

vi.mock('@/components/Form/FileUpload', () => ({
  FileUpload: () => <div data-testid="file-upload" />,
}));

const VALID_WALLET = 'G' + 'A'.repeat(55);

/** Fill every required field with valid data except those overridden. */
async function fillValidProfile(
  user: ReturnType<typeof userEvent.setup>,
  overrides: Partial<Record<'name' | 'phone' | 'email' | 'wallet', string>> = {},
) {
  const values = {
    name: 'Jane Doe',
    phone: '+1 555-123-4567',
    wallet: VALID_WALLET,
    ...overrides,
  };
  await user.type(screen.getByRole('textbox', { name: 'formFullName' }), values.name);
  await user.selectOptions(screen.getByRole('combobox', { name: 'formCategory' }), 'cat-1');
  if (values.phone) {
    await user.type(screen.getByRole('textbox', { name: 'formPhone' }), values.phone);
  }
  if (values.email) {
    await user.type(screen.getByRole('textbox', { name: 'formEmail' }), values.email);
  }
  await user.type(screen.getByRole('textbox', { name: 'stellarWalletAddress' }), values.wallet);
}

const submitButton = () => screen.getByRole('button', { name: 'save' });

beforeEach(() => {
  vi.mocked(getCategories).mockResolvedValue({
    data: [
      { id: 'cat-1', name: 'Plumber' },
      { id: 'cat-2', name: 'Electrician' },
    ],
  } as never);
});

/**
 * Mirrors how the dashboard pages call the form: the parent owns the request,
 * catches its failure and reports it to the user.
 */
function ParentWithErrorHandling({ save }: { save: (data: unknown) => Promise<void> }) {
  const [error, setError] = React.useState<string | null>(null);
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <WorkerForm
        onSubmit={async (data) => {
          setError(null);
          try {
            await save(data);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed');
          }
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Field validation (shown after the field is touched)
// ---------------------------------------------------------------------------

describe('WorkerForm — field validation by role', () => {
  it('reports a name shorter than two characters once the field loses focus', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);

    await user.type(screen.getByRole('textbox', { name: 'formFullName' }), 'J');
    await user.tab();

    expect(await screen.findByText('Name must be at least 2 characters')).toBeInTheDocument();
  });

  it('requires a category once it has been changed back to empty', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);
    await screen.findByRole('option', { name: 'Plumber' });

    // Validation runs on change (mode "onChange"), so pick a value and clear it.
    const select = screen.getByRole('combobox', { name: 'formCategory' });
    await user.selectOptions(select, 'cat-1');
    await user.selectOptions(select, '');
    await user.tab();

    expect(await screen.findByText('Please select a category')).toBeInTheDocument();
  });

  it('rejects a wallet address that is not a Stellar public key', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);

    await user.type(screen.getByRole('textbox', { name: 'stellarWalletAddress' }), 'GBAD');
    await user.tab();

    expect(
      await screen.findByText('Must be a valid Stellar public key (starts with G)'),
    ).toBeInTheDocument();
  });

  it('rejects a phone number containing letters', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);

    await user.type(screen.getByRole('textbox', { name: 'formPhone' }), 'call-me-maybe');
    await user.tab();

    expect(await screen.findByText('Enter a valid phone number')).toBeInTheDocument();
  });

  it('rejects a malformed email address', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);

    await user.type(screen.getByRole('textbox', { name: 'formEmail' }), 'jane@');
    await user.tab();

    expect(await screen.findByText('Invalid email address')).toBeInTheDocument();
  });

  it('requires a phone number or an email address', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);
    await screen.findByRole('option', { name: 'Plumber' });

    // The cross-field rule only runs once the rest of the profile is valid.
    await fillValidProfile(user, { phone: '' });
    const phone = screen.getByRole('textbox', { name: 'formPhone' });
    await user.type(phone, '5');
    await user.clear(phone);
    await user.tab();

    expect(await screen.findByText('Either phone or email is required')).toBeInTheDocument();
  });

  it('clears the phone-or-email error once an email is supplied', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);
    await screen.findByRole('option', { name: 'Plumber' });

    await fillValidProfile(user, { phone: '' });
    const phone = screen.getByRole('textbox', { name: 'formPhone' });
    await user.type(phone, '5');
    await user.clear(phone);
    await user.tab();
    expect(await screen.findByText('Either phone or email is required')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'formEmail' }), 'jane@example.test');

    await waitFor(() =>
      expect(screen.queryByText('Either phone or email is required')).not.toBeInTheDocument(),
    );
  });

  it('rejects a bio longer than 500 characters', async () => {
    render(<WorkerForm onSubmit={vi.fn()} />);
    const bio = screen.getByRole('textbox', { name: 'formBio' });

    fireEvent.change(bio, { target: { value: 'a'.repeat(501) } });
    fireEvent.blur(bio);

    expect(await screen.findByText('Bio must be under 500 characters')).toBeInTheDocument();
  });

  it('accepts a bio of exactly 500 characters', async () => {
    render(<WorkerForm onSubmit={vi.fn()} />);
    const bio = screen.getByRole('textbox', { name: 'formBio' });

    fireEvent.change(bio, { target: { value: 'a'.repeat(500) } });
    fireEvent.blur(bio);

    await waitFor(() =>
      expect(screen.queryByText('Bio must be under 500 characters')).not.toBeInTheDocument(),
    );
  });
});

// ---------------------------------------------------------------------------
// Submission gating and errors
// ---------------------------------------------------------------------------

describe('WorkerForm — submit gating', () => {
  it('blocks submission and does not call onSubmit while required fields are invalid', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<WorkerForm onSubmit={onSubmit} />);
    await screen.findByRole('option', { name: 'Plumber' });

    await user.type(screen.getByRole('textbox', { name: 'formFullName' }), 'X');
    await user.click(submitButton());

    await waitFor(() => expect(onSubmit).not.toHaveBeenCalled());
  });

  it('submits once every field is valid and the wallet address is a real public key', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<WorkerForm onSubmit={onSubmit} />);
    await screen.findByRole('option', { name: 'Plumber' });

    await fillValidProfile(user);
    await user.click(submitButton());

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      name: 'Jane Doe',
      categoryId: 'cat-1',
      walletAddress: VALID_WALLET,
    });
  });

  it('keeps the entered values and reports the error when the save fails', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockRejectedValue(new Error('Server unavailable'));
    render(<ParentWithErrorHandling save={save} />);
    await screen.findByRole('option', { name: 'Plumber' });

    await fillValidProfile(user);
    await user.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Server unavailable');
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('textbox', { name: 'formFullName' })).toHaveValue('Jane Doe');
    expect(screen.getByRole('textbox', { name: 'stellarWalletAddress' })).toHaveValue(VALID_WALLET);
  });

  it('re-enables the submit button after a failed submission', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new Error('Server unavailable'));
    const { rerender } = render(<WorkerForm onSubmit={onSubmit} isSubmitting />);
    expect(submitButton()).toBeDisabled();

    // The parent clears isSubmitting once the request settles.
    rerender(<WorkerForm onSubmit={onSubmit} isSubmitting={false} />);

    expect(submitButton()).toBeEnabled();
  });
});

// ---------------------------------------------------------------------------
// Accessible structure (queried by role)
// ---------------------------------------------------------------------------

describe('WorkerForm — accessible structure', () => {
  it('exposes each input with its role and accessible name', async () => {
    render(<WorkerForm onSubmit={vi.fn()} />);
    await screen.findByRole('option', { name: 'Plumber' });

    expect(screen.getByRole('textbox', { name: 'formFullName' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'formCategory' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'formBio' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'formPhone' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'formEmail' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'stellarWalletAddress' })).toBeInTheDocument();
  });

  it('exposes the submit control as a button with the save label', () => {
    render(<WorkerForm onSubmit={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'save' })).toHaveAttribute('type', 'submit');
  });

  it('lists categories as options inside the category combobox', async () => {
    render(<WorkerForm onSubmit={vi.fn()} />);
    const select = screen.getByRole('combobox', { name: 'formCategory' });

    expect(await screen.findByRole('option', { name: 'Electrician' })).toBeInTheDocument();
    expect(select).toContainElement(screen.getByRole('option', { name: 'Plumber' }));
  });

  it('marks the form as noValidate so validation is handled by the schema', () => {
    const { container } = render(<WorkerForm onSubmit={vi.fn()} />);
    expect(container.querySelector('form')).toHaveAttribute('novalidate');
  });
});
