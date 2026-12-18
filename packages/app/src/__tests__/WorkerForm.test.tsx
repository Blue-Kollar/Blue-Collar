/**
 * WorkerForm.test.tsx — unit tests for the worker profile form and its shared
 * validation schema (issue #1989).
 *
 * Pins the current behaviour the modularisation must preserve: schema rules
 * (required fields, phone-or-email refinement, bio length, Stellar address
 * format), field rendering and prefill, category loading, the submit payload
 * (including the selected avatar file), error display after blur, and the
 * submitting / custom-label states.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import WorkerForm, { workerSchema } from '@/components/WorkerForm';
import { createWorkerSchema } from '@bluecollar/types';
import { getCategories } from '@/lib/api';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@/lib/api', () => ({
  getCategories: vi.fn(),
}));

// FileUpload is exercised separately; here we only need to drive its onChange.
const fileUploadProps = vi.hoisted(() => ({ last: null as null | Record<string, unknown> }));
vi.mock('@/components/Form/FileUpload', () => ({
  FileUpload: (props: {
    onChange: (files: FileList | null) => void;
    existingUrl?: string | null;
  }) => {
    fileUploadProps.last = props as unknown as Record<string, unknown>;
    return (
      <button
        type="button"
        data-testid="pick-file"
        onClick={() =>
          props.onChange({
            0: new File(['x'], 'me.png', { type: 'image/png' }),
            length: 1,
          } as unknown as FileList)
        }
      >
        pick
      </button>
    );
  },
}));

const VALID_WALLET = 'G' + 'A'.repeat(55);

const validInput = {
  name: 'Jane Doe',
  categoryId: 'cat-1',
  phone: '+1 555-123-4567',
  email: '',
  bio: 'Ten years of experience',
  walletAddress: VALID_WALLET,
};

beforeEach(() => {
  vi.mocked(getCategories).mockResolvedValue({
    data: [
      { id: 'cat-1', name: 'Plumber' },
      { id: 'cat-2', name: 'Electrician' },
    ],
  } as never);
  fileUploadProps.last = null;
});

// ---------------------------------------------------------------------------
// Shared schema
// ---------------------------------------------------------------------------

describe('workerSchema (shared validation)', () => {
  it('is the same schema exported by @bluecollar/types', () => {
    expect(workerSchema).toBe(createWorkerSchema);
  });

  it('accepts a complete valid profile', () => {
    expect(workerSchema.safeParse(validInput).success).toBe(true);
  });

  it('rejects a name shorter than two characters', () => {
    const result = workerSchema.safeParse({ ...validInput, name: 'J' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toContain(
      'Name must be at least 2 characters',
    );
  });

  it('requires a category', () => {
    const result = workerSchema.safeParse({ ...validInput, categoryId: '' });
    expect(result.error?.issues.map((i) => i.message)).toContain('Please select a category');
  });

  it('requires either a phone number or an email', () => {
    const result = workerSchema.safeParse({ ...validInput, phone: '', email: '' });
    expect(result.success).toBe(false);
    const refine = result.error?.issues.find(
      (i) => i.message === 'Either phone or email is required',
    );
    expect(refine?.path).toEqual(['phone']);
  });

  it('accepts an email in place of a phone number', () => {
    const result = workerSchema.safeParse({
      ...validInput,
      phone: '',
      email: 'jane@example.com',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a malformed email', () => {
    const result = workerSchema.safeParse({ ...validInput, email: 'not-an-email' });
    expect(result.error?.issues.map((i) => i.message)).toContain('Invalid email address');
  });

  it('rejects a bio longer than 500 characters', () => {
    const result = workerSchema.safeParse({ ...validInput, bio: 'a'.repeat(501) });
    expect(result.error?.issues.map((i) => i.message)).toContain(
      'Bio must be under 500 characters',
    );
  });

  it('accepts a bio of exactly 500 characters', () => {
    expect(workerSchema.safeParse({ ...validInput, bio: 'a'.repeat(500) }).success).toBe(true);
  });

  it('rejects a phone number with invalid characters', () => {
    const result = workerSchema.safeParse({ ...validInput, phone: 'call me maybe!' });
    expect(result.error?.issues.map((i) => i.message)).toContain('Enter a valid phone number');
  });

  it('rejects a wallet address that is not a Stellar public key', () => {
    const result = workerSchema.safeParse({ ...validInput, walletAddress: 'CNOTAWALLET' });
    expect(result.error?.issues.map((i) => i.message)).toContain(
      'Must be a valid Stellar public key (starts with G)',
    );
  });
});

// ---------------------------------------------------------------------------
// Rendering and behaviour
// ---------------------------------------------------------------------------

describe('WorkerForm — rendering', () => {
  it('renders the core fields and the default submit label', () => {
    render(<WorkerForm onSubmit={vi.fn()} />);

    expect(screen.getByLabelText('formFullName')).toHaveAttribute('id', 'name');
    expect(screen.getByLabelText('formCategory')).toHaveAttribute('id', 'categoryId');
    expect(screen.getByLabelText('formBio')).toHaveAttribute('id', 'bio');
    expect(screen.getByLabelText('formPhone')).toHaveAttribute('id', 'phone');
    expect(screen.getByLabelText('formEmail')).toHaveAttribute('id', 'email');
    expect(screen.getByLabelText('stellarWalletAddress')).toHaveAttribute('id', 'walletAddress');
    expect(screen.getByRole('button', { name: 'save' })).toHaveAttribute('type', 'submit');
  });

  it('uses a custom submit label when provided', () => {
    render(<WorkerForm onSubmit={vi.fn()} submitLabel="Create profile" />);
    expect(screen.getByRole('button', { name: 'Create profile' })).toBeInTheDocument();
  });

  it('disables the submit button while submitting', () => {
    render(<WorkerForm onSubmit={vi.fn()} isSubmitting />);
    expect(screen.getByRole('button', { name: 'save' })).toBeDisabled();
  });

  it('prefills inputs from defaultValues', () => {
    render(
      <WorkerForm
        onSubmit={vi.fn()}
        defaultValues={{ name: 'Prefilled', phone: '+1 555 000 1111' }}
      />,
    );
    expect(screen.getByLabelText('formFullName')).toHaveValue('Prefilled');
    expect(screen.getByLabelText('formPhone')).toHaveValue('+1 555 000 1111');
  });

  it('passes the existing avatar URL to the file upload', () => {
    render(<WorkerForm onSubmit={vi.fn()} existingAvatar="https://example.com/me.jpg" />);
    expect(fileUploadProps.last?.existingUrl).toBe('https://example.com/me.jpg');
  });

  it('loads categories into the category select', async () => {
    render(<WorkerForm onSubmit={vi.fn()} />);
    expect(await screen.findByRole('option', { name: 'Plumber' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Electrician' })).toHaveValue('cat-2');
    expect(screen.getByRole('option', { name: 'selectCategory' })).toHaveValue('');
  });

  it('keeps the form usable when loading categories fails', async () => {
    vi.mocked(getCategories).mockRejectedValueOnce(new Error('offline'));
    render(<WorkerForm onSubmit={vi.fn()} />);
    await waitFor(() => expect(getCategories).toHaveBeenCalled());
    expect(screen.getByLabelText('formFullName')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Plumber' })).not.toBeInTheDocument();
  });
});

describe('WorkerForm — submission', () => {
  it('submits the entered values and a null avatar when no file is chosen', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<WorkerForm onSubmit={onSubmit} />);

    await screen.findByRole('option', { name: 'Plumber' });
    await user.type(screen.getByLabelText('formFullName'), 'Jane Doe');
    await user.selectOptions(screen.getByLabelText('formCategory'), 'cat-1');
    await user.type(screen.getByLabelText('formPhone'), '+1 555-123-4567');
    await user.type(screen.getByLabelText('stellarWalletAddress'), VALID_WALLET);
    await user.click(screen.getByRole('button', { name: 'save' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Jane Doe',
        categoryId: 'cat-1',
        phone: '+1 555-123-4567',
        walletAddress: VALID_WALLET,
      }),
      null,
    );
  });

  it('passes the chosen avatar file through to onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<WorkerForm onSubmit={onSubmit} defaultValues={validInput} />);

    await user.click(screen.getByTestId('pick-file'));
    await user.click(screen.getByRole('button', { name: 'save' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const [, file] = onSubmit.mock.calls[0];
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe('me.png');
  });

  it('does not call onSubmit when required fields are missing', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<WorkerForm onSubmit={onSubmit} />);

    await user.click(screen.getByRole('button', { name: 'save' }));

    await waitFor(() => expect(onSubmit).not.toHaveBeenCalled());
  });

  it('shows the name error once the name field has been touched', async () => {
    const user = userEvent.setup();
    render(<WorkerForm onSubmit={vi.fn()} />);

    await user.type(screen.getByLabelText('formFullName'), 'J');
    await user.tab();

    expect(await screen.findByText('Name must be at least 2 characters')).toBeInTheDocument();
  });

  it('notifies onChange with the current form values', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<WorkerForm onSubmit={vi.fn()} onChange={onChange} />);

    await user.type(screen.getByLabelText('formFullName'), 'Ana');

    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Ana' })),
    );
  });
});
