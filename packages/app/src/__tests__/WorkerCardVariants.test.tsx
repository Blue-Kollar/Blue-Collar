/**
 * WorkerCardVariants.test.tsx — unit tests for the Compact, Standard and
 * Featured worker card variants (issue #1991).
 *
 * These pin the current rendered behaviour of each variant (links, initials,
 * avatar, compare selection, rating, optional fields, active badge) so the
 * variant-API refactor can be checked against them.
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  CompactWorkerCard,
  StandardWorkerCard,
  FeaturedWorkerCard,
} from '@/components/WorkerCardVariants';
import type { Worker } from '@/types';

const compareState = vi.hoisted(() => ({
  toggle: vi.fn(),
  isSelected: vi.fn(() => false),
  isFull: false,
}));

vi.mock('@/context/CompareContext', () => ({
  useCompare: () => compareState,
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: any) => <img src={src} alt={alt} className={className} />,
}));

vi.mock('@/components/BookmarkButton', () => ({
  default: ({ workerId }: { workerId: string }) => (
    <button type="button" data-testid={`bookmark-${workerId}`} />
  ),
}));

vi.mock('@/components/StarRating', () => ({
  default: ({ rating }: { rating: number }) => <span data-testid="star-rating">{rating}</span>,
}));

const baseWorker: Worker = {
  id: 'w1',
  name: 'Jane Doe',
  isVerified: false,
  category: { id: 'c1', name: 'Plumber' },
};

beforeEach(() => {
  compareState.toggle.mockReset();
  compareState.isSelected.mockReset().mockReturnValue(false);
  compareState.isFull = false;
});

describe('CompactWorkerCard', () => {
  it('renders name, category and links to the worker profile', () => {
    render(<CompactWorkerCard worker={baseWorker} />);
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('Plumber')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/workers/w1');
  });

  it('shows two-letter initials when there is no avatar', () => {
    render(<CompactWorkerCard worker={baseWorker} />);
    expect(screen.getByText('JD')).toBeInTheDocument();
  });

  it('uses only the first two words for initials', () => {
    render(<CompactWorkerCard worker={{ ...baseWorker, name: 'Mary Anne Smith' }} />);
    expect(screen.getByText('MA')).toBeInTheDocument();
  });

  it('renders an image instead of initials when an avatar is provided', () => {
    render(<CompactWorkerCard worker={{ ...baseWorker, avatar: 'https://example.com/a.jpg' }} />);
    const img = screen.getByRole('img', { name: 'Jane Doe' });
    expect(img).toHaveAttribute('src', 'https://example.com/a.jpg');
    expect(screen.queryByText('JD')).not.toBeInTheDocument();
  });

  it('shows rating and review count only when a rating exists', () => {
    const { rerender } = render(<CompactWorkerCard worker={baseWorker} />);
    expect(screen.queryByText(/\(/)).not.toBeInTheDocument();

    rerender(
      <CompactWorkerCard worker={{ ...baseWorker, averageRating: 4.25, reviewCount: 12 }} />,
    );
    expect(screen.getByText('4.3 (12)')).toBeInTheDocument();
  });

  it('reflects selection state on the compare checkbox', () => {
    compareState.isSelected.mockReturnValue(true);
    render(<CompactWorkerCard worker={baseWorker} />);
    expect(screen.getByRole('checkbox', { name: 'Compare Jane Doe' })).toBeChecked();
  });

  it('calls toggle with the worker when the checkbox changes', () => {
    render(<CompactWorkerCard worker={baseWorker} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Compare Jane Doe' }));
    expect(compareState.toggle).toHaveBeenCalledWith(baseWorker);
  });

  it('disables an unselected checkbox when the compare list is full', () => {
    compareState.isFull = true;
    render(<CompactWorkerCard worker={baseWorker} />);
    expect(screen.getByRole('checkbox', { name: 'Compare Jane Doe' })).toBeDisabled();
  });

  it('keeps a selected checkbox enabled even when the compare list is full', () => {
    compareState.isFull = true;
    compareState.isSelected.mockReturnValue(true);
    render(<CompactWorkerCard worker={baseWorker} />);
    expect(screen.getByRole('checkbox', { name: 'Compare Jane Doe' })).toBeEnabled();
  });

  it('renders the bookmark button for the worker', () => {
    render(<CompactWorkerCard worker={baseWorker} />);
    expect(screen.getByTestId('bookmark-w1')).toBeInTheDocument();
  });

  it('does not render bio or location (compact layout)', () => {
    render(<CompactWorkerCard worker={{ ...baseWorker, bio: 'Bio text', location: 'Lagos' }} />);
    expect(screen.queryByText('Bio text')).not.toBeInTheDocument();
    expect(screen.queryByText('Lagos')).not.toBeInTheDocument();
  });
});

describe('StandardWorkerCard', () => {
  it('renders name, category, profile link and view-profile CTA', () => {
    render(<StandardWorkerCard worker={baseWorker} />);
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('Plumber')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/workers/w1');
    expect(screen.getByText('viewProfile')).toBeInTheDocument();
  });

  it('shows initials, or the avatar image when present', () => {
    const { unmount } = render(<StandardWorkerCard worker={baseWorker} />);
    expect(screen.getByText('JD')).toBeInTheDocument();
    unmount();

    render(<StandardWorkerCard worker={{ ...baseWorker, avatar: 'https://example.com/b.jpg' }} />);
    expect(screen.getByRole('img', { name: 'Jane Doe' })).toHaveAttribute(
      'src',
      'https://example.com/b.jpg',
    );
  });

  it('shows the verified badge only for verified workers', () => {
    const { rerender } = render(<StandardWorkerCard worker={baseWorker} />);
    expect(screen.queryByLabelText('verified')).not.toBeInTheDocument();

    rerender(<StandardWorkerCard worker={{ ...baseWorker, isVerified: true }} />);
    expect(screen.getByLabelText('verified')).toBeInTheDocument();
  });

  it('renders bio, location and rating when provided', () => {
    render(
      <StandardWorkerCard
        worker={{
          ...baseWorker,
          bio: 'Ten years of pipe work',
          location: 'Lagos, Nigeria',
          averageRating: 4.5,
          reviewCount: 8,
        }}
      />,
    );
    expect(screen.getByText('Ten years of pipe work')).toBeInTheDocument();
    expect(screen.getByText('Lagos, Nigeria')).toBeInTheDocument();
    expect(screen.getByTestId('star-rating')).toHaveTextContent('4.5');
    expect(screen.getByText('4.5 (8)')).toBeInTheDocument();
  });

  it('omits bio, location and rating when they are absent', () => {
    render(<StandardWorkerCard worker={baseWorker} />);
    expect(screen.queryByTestId('star-rating')).not.toBeInTheDocument();
    expect(screen.queryByText(/Lagos/)).not.toBeInTheDocument();
  });

  it('exposes a compare checkbox with the translated label', () => {
    render(<StandardWorkerCard worker={baseWorker} />);
    expect(screen.getByRole('checkbox', { name: 'Compare Jane Doe' })).toBeInTheDocument();
    expect(screen.getByText('compare')).toBeInTheDocument();
  });

  it('calls toggle with the worker when the checkbox changes', () => {
    render(<StandardWorkerCard worker={baseWorker} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Compare Jane Doe' }));
    expect(compareState.toggle).toHaveBeenCalledWith(baseWorker);
  });

  it('disables an unselected checkbox when the compare list is full', () => {
    compareState.isFull = true;
    render(<StandardWorkerCard worker={baseWorker} />);
    expect(screen.getByRole('checkbox', { name: 'Compare Jane Doe' })).toBeDisabled();
  });
});

describe('FeaturedWorkerCard', () => {
  it('renders heading, category, profile link and CTA', () => {
    render(<FeaturedWorkerCard worker={baseWorker} />);
    expect(screen.getByRole('heading', { name: 'Jane Doe' })).toBeInTheDocument();
    expect(screen.getByText('Plumber')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/workers/w1');
    expect(screen.getByText('viewFullProfile')).toBeInTheDocument();
  });

  it('shows the active status badge by default', () => {
    render(<FeaturedWorkerCard worker={baseWorker} />);
    expect(screen.getByText('active')).toBeInTheDocument();
  });

  it('hides the active status badge when the worker is inactive', () => {
    render(<FeaturedWorkerCard worker={{ ...baseWorker, isActive: false }} />);
    expect(screen.queryByText('active')).not.toBeInTheDocument();
  });

  it('shows initials, or the avatar image when present', () => {
    const { unmount } = render(<FeaturedWorkerCard worker={baseWorker} />);
    expect(screen.getByText('JD')).toBeInTheDocument();
    unmount();

    render(<FeaturedWorkerCard worker={{ ...baseWorker, avatar: 'https://example.com/c.jpg' }} />);
    expect(screen.getByRole('img', { name: 'Jane Doe' })).toHaveAttribute(
      'src',
      'https://example.com/c.jpg',
    );
  });

  it('shows the verified badge only for verified workers', () => {
    const { rerender } = render(<FeaturedWorkerCard worker={baseWorker} />);
    expect(screen.queryByLabelText('verified')).not.toBeInTheDocument();

    rerender(<FeaturedWorkerCard worker={{ ...baseWorker, isVerified: true }} />);
    expect(screen.getByLabelText('verified')).toBeInTheDocument();
  });

  it('renders five stars and a rating summary with the review label', () => {
    const { container } = render(
      <FeaturedWorkerCard worker={{ ...baseWorker, averageRating: 3.6, reviewCount: 5 }} />,
    );
    // One <svg> per star; a rating of 3.6 rounds to 4 filled stars.
    const stars = container.querySelectorAll('svg.text-yellow-400, svg.text-gray-300');
    expect(stars).toHaveLength(5);
    expect(container.querySelectorAll('svg.text-yellow-400')).toHaveLength(4);
    expect(screen.getByText('3.6 (5 reviews)')).toBeInTheDocument();
  });

  it('omits the rating block when no rating exists', () => {
    render(<FeaturedWorkerCard worker={baseWorker} />);
    expect(screen.queryByText(/reviews\)/)).not.toBeInTheDocument();
  });

  it('renders bio and location when provided', () => {
    render(
      <FeaturedWorkerCard
        worker={{ ...baseWorker, bio: 'Featured bio', location: 'Accra, Ghana' }}
      />,
    );
    expect(screen.getByText('Featured bio')).toBeInTheDocument();
    expect(screen.getByText('Accra, Ghana')).toBeInTheDocument();
  });

  it('does not render a compare checkbox', () => {
    render(<FeaturedWorkerCard worker={baseWorker} />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
