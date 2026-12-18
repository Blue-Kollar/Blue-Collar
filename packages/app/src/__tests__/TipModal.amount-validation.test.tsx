/**
 * Amount validation and fee-summary behaviour of TipModal.
 *
 * Tests only. Pins the observable rules a pure amount-validation util must
 * preserve when TipModal is split: invalid amounts keep the submit disabled
 * and never reach the wallet, valid amounts enable submit, and the summary
 * adds the flat network fee.
 */
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import messages from '@/messages/en.json';
import TipModal from '@/components/TipModal';

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('next-intl', () => ({
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) => {
    const raw: string =
      (messages as Record<string, Record<string, string>>)[namespace]?.[key] ??
      `${namespace}.${key}`;
    if (!params) return raw;
    return Object.entries(params).reduce(
      (acc, [name, value]) => acc.split(`{${name}}`).join(String(value)),
      raw,
    );
  },
}));

const mockConnect = vi.fn();
const mockSignTransaction = vi.fn();
vi.mock('@/hooks/useWallet', () => ({
  useWallet: () => ({
    publicKey: 'GSENDER0000000000',
    networkPassphrase: null,
    connect: mockConnect,
    signTransaction: mockSignTransaction,
  }),
  FreighterNotInstalledError: class FreighterNotInstalledError extends Error {},
  WalletNotConnectedError: class WalletNotConnectedError extends Error {},
}));

vi.mock('@stellar/stellar-sdk', () => {
  const builder = {
    addOperation: () => builder,
    setTimeout: () => builder,
    build: () => ({ toXDR: () => 'MOCK_XDR' }),
  };
  return {
    TransactionBuilder: vi.fn(() => builder),
    Operation: { payment: vi.fn(() => ({})) },
    Asset: { native: vi.fn(() => ({})) },
    BASE_FEE: '100',
    Server: vi.fn(() => ({ loadAccount: vi.fn().mockResolvedValue({}) })),
  };
});

vi.mock('lucide-react', () => ({
  X: () => <span />,
  Loader2: () => <span />,
  CheckCircle2: () => <span />,
  AlertCircle: () => <span />,
  ExternalLink: () => <span />,
  Zap: () => <span />,
}));

function renderAndOpen() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TipModal workerName="John Plumber" walletAddress="GABCDEF1234567890" />
    </QueryClientProvider>,
  );
  return screen.getByRole('button', { name: /send tip/i });
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(renderAndOpen());
  return screen.findByRole('dialog');
}

describe('TipModal – amount validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignTransaction.mockResolvedValue('SIGNED_XDR');
  });

  it.each(['0', '-1', '-0.5'])(
    'keeps submit disabled for non-positive amount %s',
    async (value) => {
      const user = userEvent.setup();
      const dialog = await openDialog(user);
      await user.type(within(dialog).getByRole('spinbutton'), value);
      expect(within(dialog).getByRole('button', { name: /^send tip$/i })).toBeDisabled();
    },
  );

  it('keeps submit disabled when the amount is empty', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    expect(within(dialog).getByRole('button', { name: /^send tip$/i })).toBeDisabled();
  });

  it('enables submit for the smallest stroop-precision amount', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByRole('spinbutton'), '0.0000001');
    expect(within(dialog).getByRole('button', { name: /^send tip$/i })).toBeEnabled();
  });

  it('does not ask the wallet to sign when submit is disabled', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByRole('spinbutton'), '0');
    await user.click(within(dialog).getByRole('button', { name: /^send tip$/i }));
    expect(mockSignTransaction).not.toHaveBeenCalled();
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it('summary shows amount plus the flat 0.00001 XLM network fee', async () => {
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByRole('spinbutton'), '1.5');
    expect(within(dialog).getByText('1.5000100 XLM')).toBeInTheDocument();
  });
});
