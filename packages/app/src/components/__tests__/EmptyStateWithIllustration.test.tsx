import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '@/messages/en.json';
import EmptyStateWithIllustration from '../EmptyStateWithIllustration';

function renderEmptyState(props: React.ComponentProps<typeof EmptyStateWithIllustration>) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <EmptyStateWithIllustration {...props} />
    </NextIntlClientProvider>,
  );
}

const VARIANTS = [
  {
    variant: 'no-workers' as const,
    title: 'No workers listed yet',
    description: 'Be the first to add a skilled worker to the community.',
    cta: 'Add a Worker',
    href: '/dashboard/workers/new',
  },
  {
    variant: 'no-bookmarks' as const,
    title: 'No saved workers yet',
    description: 'Bookmark workers you like to find them quickly later.',
    cta: 'Browse workers',
    href: '/workers',
  },
  {
    variant: 'no-reviews' as const,
    title: 'No reviews yet',
    description: 'Be the first to share your experience with this worker.',
    cta: 'Write a Review',
    href: '#review-form',
  },
  {
    variant: 'no-search-results' as const,
    title: 'No results found',
    description: 'Try different keywords, a broader location, or remove some filters.',
    cta: 'Clear Filters',
    href: '/workers',
  },
  {
    variant: 'no-transactions' as const,
    title: 'No transaction history',
    description: 'Your transactions will appear here once you start tipping workers.',
    cta: 'Browse workers',
    href: '/workers',
  },
];

describe('EmptyStateWithIllustration', () => {
  describe.each(VARIANTS)('variant $variant', ({ variant, title, description, cta, href }) => {
    it('renders the translated title, description and CTA', () => {
      renderEmptyState({ variant });

      expect(screen.getByText(title)).toBeInTheDocument();
      expect(screen.getByText(description)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: cta })).toBeInTheDocument();
    });

    it('links the CTA to the default route for the variant', () => {
      renderEmptyState({ variant });

      expect(screen.getByRole('link', { name: cta })).toHaveAttribute('href', href);
    });

    it('renders a decorative illustration hidden from assistive technology', () => {
      const { container } = renderEmptyState({ variant });

      const illustration = container.querySelector('svg');
      expect(illustration).not.toBeNull();
      expect(illustration).toHaveAttribute('aria-hidden', 'true');
    });
  });

  it('uses ctaHref instead of the default route when provided', () => {
    renderEmptyState({ variant: 'no-workers', ctaHref: '/custom/target' });

    expect(screen.getByRole('link', { name: 'Add a Worker' })).toHaveAttribute(
      'href',
      '/custom/target',
    );
  });

  it('keeps the illustration slot as the only visual element per variant', () => {
    const { container } = renderEmptyState({ variant: 'no-search-results' });

    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });
});
