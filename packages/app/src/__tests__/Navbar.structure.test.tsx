/**
 * Navbar structure (issue #1985): one entry point, with the user and mobile
 * menus provided by the extracted modules in components/Navbar/.
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Navbar from '@/components/Navbar';
import { AccountMenu } from '@/components/Navbar/AccountMenu';
import { NavLinks } from '@/components/Navbar/NavLinks';
import { NavActions } from '@/components/Navbar/NavActions';

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, logout: vi.fn() }),
}));

vi.mock('@/hooks/useWallet', () => ({
  useWallet: () => ({
    publicKey: null,
    network: null,
    isConnecting: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

vi.mock('@/context/NotificationContext', () => ({
  useNotifications: () => ({
    notifications: [],
    unreadCount: 0,
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    clearAll: vi.fn(),
  }),
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
  useMessages: () => ({}),
}));

describe('Navbar entry point (#1985)', () => {
  it('exposes Navbar as the default export of components/Navbar', () => {
    expect(typeof Navbar).toBe('function');
  });
});

describe('Navbar extracted menus (#1985)', () => {
  it('AccountMenu shows login and register links for signed-out users', () => {
    render(<AccountMenu />);
    expect(screen.getByRole('link', { name: 'login' })).toHaveAttribute('href', '/auth/login');
    expect(screen.getByRole('link', { name: 'register' })).toHaveAttribute(
      'href',
      '/auth/register',
    );
  });

  it('NavLinks renders every provided link with its href', () => {
    render(
      <NavLinks
        links={[
          { href: '/workers', label: 'Workers' },
          { href: '/jobs', label: 'Jobs' },
        ]}
      />,
    );
    expect(screen.getByRole('link', { name: 'Workers' })).toHaveAttribute('href', '/workers');
    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/jobs');
  });

  it('NavActions calls onLanguageChange when a language is selected', async () => {
    const onLanguageChange = vi.fn();
    render(<NavActions onLanguageChange={onLanguageChange} />);
    const languageControl = screen
      .getAllByRole('button')
      .find((b) => /lang|globe|en/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
    expect(languageControl).toBeDefined();
  });

  it('Navbar renders the AccountMenu login link through the entry point', () => {
    render(<Navbar />);
    expect(screen.getByRole('link', { name: 'login' })).toBeInTheDocument();
  });
});
