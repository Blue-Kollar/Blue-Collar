import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import StarRating from '../StarRating';

describe('StarRating accessibility', () => {
  it('exposes the rating as a radio group', () => {
    render(<StarRating rating={4} />);

    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
  });

  it('renders one radio per star up to max', () => {
    render(<StarRating rating={3} max={5} />);

    const group = screen.getByRole('radiogroup');
    expect(within(group).getAllByRole('radio')).toHaveLength(5);
  });

  it('checks the radio matching the rounded rating', () => {
    render(<StarRating rating={3.4} />);

    const radios = screen.getAllByRole('radio');
    const checked = radios.filter((radio) => radio.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
    expect(radios.indexOf(checked[0]!)).toBe(2);
  });

  it('marks the group as read-only so assistive technology knows it is not editable', () => {
    render(<StarRating rating={4} />);

    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-readonly', 'true');
  });

  it('provides a text alternative for the rating', () => {
    render(<StarRating rating={4} max={5} />);

    expect(screen.getByText('4 out of 5 stars')).toBeInTheDocument();
  });

  it('uses the max prop in the text alternative', () => {
    render(<StarRating rating={7} max={10} />);

    expect(screen.getByText('7 out of 10 stars')).toBeInTheDocument();
  });

  it('does not expose the decorative star icons to assistive technology', () => {
    const { container } = render(<StarRating rating={5} />);

    const icons = container.querySelectorAll('svg');
    expect(icons).toHaveLength(5);
    icons.forEach((icon) => expect(icon).toHaveAttribute('aria-hidden', 'true'));
  });
});
