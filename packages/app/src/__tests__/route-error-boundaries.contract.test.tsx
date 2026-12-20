import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from './render-with-intl';
import ErrorBoundary from '@/components/ErrorBoundary';

const appRoot = resolve(__dirname, '../app/[locale]');

describe('route error boundaries (#2001)', () => {
  it('shows a localized fallback and calls the route reset callback', () => {
    const reset = vi.fn();
    const error = Object.assign(new Error('Private failure'), { digest: 'route-42' });
    renderWithIntl(<ErrorBoundary error={error} reset={reset} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.queryByText('Private failure')).not.toBeInTheDocument();
    expect(screen.getByText(/route-42/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(reset).toHaveBeenCalledOnce();
  });

  it.each([
    'error.tsx',
    'dashboard/error.tsx',
    'jobs/error.tsx',
    'messages/error.tsx',
    'workers/error.tsx',
  ])('forwards the route error and reset callback in %s', (route) => {
    const source = readFileSync(resolve(appRoot, route), 'utf8');
    expect(source).toMatch(/<ErrorBoundary\b/);
    expect(source).toMatch(/\berror=\{error\}/);
    expect(source).toMatch(/\breset=\{reset\}/);
  });

  it('reports route failures through the shared logger', () => {
    const source = readFileSync(resolve(__dirname, '../components/ErrorBoundary.tsx'), 'utf8');
    expect(source).toMatch(/logger\.(error|captureException)\(error/);
  });
});
