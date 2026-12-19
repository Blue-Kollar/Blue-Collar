/**
 * WorkerForm.completion.test.tsx — profile-completion helpers exported from
 * WorkerForm (issue #2071). Covers the percentage calculation and the
 * checklist rendering, queried by role.
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useProfileCompletion, ProfileCompletionBar } from '@/components/WorkerForm';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const EMPTY = {};

const COMPLETE = {
  name: 'Jane Doe',
  categoryId: 'cat-1',
  bio: 'Ten years of experience',
  phone: '+1 555-123-4567',
  email: 'jane@example.test',
  walletAddress: 'G' + 'A'.repeat(55),
};

describe('useProfileCompletion', () => {
  it('reports 0% and every step pending for an empty profile', () => {
    const { result } = renderHook(() => useProfileCompletion(EMPTY, false, 0, false));

    expect(result.current.percentage).toBe(0);
    expect(result.current.steps).toHaveLength(9);
    expect(result.current.steps.every((s) => !s.done)).toBe(true);
  });

  it('reports 100% when every step is satisfied', () => {
    const { result } = renderHook(() => useProfileCompletion(COMPLETE, true, 2, true));

    expect(result.current.percentage).toBe(100);
    expect(result.current.steps.every((s) => s.done)).toBe(true);
  });

  it('requires a name of at least two characters to count as done', () => {
    const { result } = renderHook(() => useProfileCompletion({ name: 'J' }, false, 0, false));

    expect(result.current.steps.find((s) => s.key === 'name')?.done).toBe(false);
  });

  it('counts the avatar, portfolio and availability flags independently', () => {
    const { result } = renderHook(() => useProfileCompletion(EMPTY, true, 1, true));
    const done = Object.fromEntries(result.current.steps.map((s) => [s.key, s.done]));

    expect(done).toMatchObject({ avatar: true, portfolio: true, availability: true, name: false });
  });

  it('rounds the percentage to the nearest whole number', () => {
    // 3 of 9 steps done → 33%
    const { result } = renderHook(() =>
      useProfileCompletion({ name: 'Jane Doe', categoryId: 'cat-1', bio: 'x' }, false, 0, false),
    );

    expect(result.current.percentage).toBe(33);
  });

  it('recomputes when the values change', () => {
    const { result, rerender } = renderHook(
      ({ values }: { values: Record<string, string> }) =>
        useProfileCompletion(values, false, 0, false),
      { initialProps: { values: EMPTY as Record<string, string> } },
    );
    expect(result.current.percentage).toBe(0);

    rerender({ values: { name: 'Jane Doe' } });

    expect(result.current.percentage).toBe(11);
  });
});

describe('ProfileCompletionBar', () => {
  const steps = [
    { key: 'name', label: 'Full name', done: true },
    { key: 'phone', label: 'Phone number', done: false },
  ];

  it('shows the heading and the percentage', () => {
    render(<ProfileCompletionBar steps={steps} percentage={50} />);

    expect(screen.getByRole('heading', { name: 'profileCompletion' })).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('lists every step label', () => {
    render(<ProfileCompletionBar steps={steps} percentage={50} />);

    expect(screen.getByText('Full name')).toBeInTheDocument();
    expect(screen.getByText('Phone number')).toBeInTheDocument();
  });

  it('dims pending steps and keeps completed steps in the default colour', () => {
    render(<ProfileCompletionBar steps={steps} percentage={50} />);

    expect(screen.getByText('Full name')).toHaveClass('text-gray-700');
    expect(screen.getByText('Phone number')).toHaveClass('text-gray-400');
  });

  it('uses the success colour once the profile is complete', () => {
    render(<ProfileCompletionBar steps={steps} percentage={100} />);

    expect(screen.getByText('100%')).toHaveClass('text-green-600');
  });

  it('sizes the progress fill to the percentage', () => {
    const { container } = render(<ProfileCompletionBar steps={steps} percentage={75} />);
    const fill = container.querySelector('div[style]');

    expect(fill).toHaveStyle({ width: '75%' });
  });

  it('exposes the checklist items within the list region', () => {
    const { container } = render(<ProfileCompletionBar steps={steps} percentage={50} />);
    const list = container.querySelector('.grid') as HTMLElement;

    expect(within(list).getByText('Full name')).toBeInTheDocument();
    expect(within(list).getByText('Phone number')).toBeInTheDocument();
  });
});
