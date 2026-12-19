/**
 * Core component accessibility + keyboard navigation tests (issue #2072).
 *
 * Scope: `packages/app/src/components` — the shared primitives that every page
 * is built from (ui/*, Form/*). Each component is rendered into jsdom with
 * deterministic props, checked with axe-core through the shared helper
 * (no blocking WCAG 2.1 A/AA violations), and exercised with the keyboard
 * only (Tab order, Enter/Space activation, Escape to dismiss).
 *
 * No sleeps, no timers, no network: everything is synchronous render +
 * user-event interactions.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/__tests__/renderWithIntl';
import { describe, it, expect, vi } from 'vitest';
import { expectNoA11yViolations } from './axe-helper';

import { Button } from '@/components/ui/button';
import { Input as UiInput } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/Form/Input';
import { Select } from '@/components/Form/Select';
import { Checkbox } from '@/components/Form/Checkbox';
import { RadioGroup } from '@/components/Form/Radio';

// ─── Axe: every core primitive renders with zero blocking violations ──────────

describe('Core components — axe (WCAG 2.1 AA)', () => {
  it('Button variants have no violations', async () => {
    const { container } = render(
      <div>
        <Button>Save changes</Button>
        <Button variant="outline">Cancel</Button>
        <Button variant="ghost" aria-label="Close menu">
          ✕
        </Button>
      </div>,
    );
    await expectNoA11yViolations(container);
  });

  it('Button disabled state has no violations', async () => {
    const { container } = render(<Button disabled>Submitting</Button>);
    await expectNoA11yViolations(container);
  });

  it('ui Input with an associated label has no violations', async () => {
    const { container } = render(
      <div>
        <label htmlFor="ui-search">Search workers</label>
        <UiInput id="ui-search" type="search" />
      </div>,
    );
    await expectNoA11yViolations(container);
  });

  it('Form Input with error and hint has no violations', async () => {
    const { container } = render(
      <Input label="Email" type="email" error="Email is required" hint="We never share it" />,
    );
    await expectNoA11yViolations(container);
  });

  it('Form Select with options has no violations', async () => {
    const { container } = render(
      <Select
        label="Category"
        placeholder="Pick one"
        options={[
          { label: 'Plumbing', value: 'plumbing' },
          { label: 'Electrical', value: 'electrical' },
        ]}
      />,
    );
    await expectNoA11yViolations(container);
  });

  it('Form Checkbox with error has no violations', async () => {
    const { container } = render(
      <Checkbox label="Accept terms" error="You must accept the terms" />,
    );
    await expectNoA11yViolations(container);
  });

  it('RadioGroup has no violations', async () => {
    const { container } = render(
      <RadioGroup
        label="Contact preference"
        name="contact"
        value="email"
        options={[
          { label: 'Email', value: 'email' },
          { label: 'Phone', value: 'phone' },
          { label: 'SMS', value: 'sms', disabled: true },
        ]}
      />,
    );
    await expectNoA11yViolations(container);
  });

  it('Card and Badge composition has no violations', async () => {
    const { container } = render(
      <Card>
        <CardHeader>
          <CardTitle>Plumbing</CardTitle>
        </CardHeader>
        <CardContent>
          <Badge>Verified</Badge>
        </CardContent>
      </Card>,
    );
    await expectNoA11yViolations(container);
  });

  it('open Dialog has no violations', async () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm booking</DialogTitle>
          </DialogHeader>
          <p>This will send a request to the worker.</p>
          <Button>Confirm</Button>
        </DialogContent>
      </Dialog>,
    );
    // Radix portals the dialog to document.body, so scan the dialog itself.
    const dialog = await screen.findByRole('dialog');
    await expectNoA11yViolations(dialog);
  });
});

// ─── Keyboard navigation ───────────────────────────────────────────────────────

describe('Core components — keyboard navigation', () => {
  it('Tab moves focus through form controls in DOM order and skips disabled ones', async () => {
    const user = userEvent.setup();
    render(
      <form>
        <Input label="First name" />
        <Checkbox label="Subscribe" />
        <Button disabled>Disabled action</Button>
        <Button>Submit</Button>
      </form>,
    );

    await user.tab();
    expect(screen.getByLabelText('First name')).toHaveFocus();

    await user.tab();
    expect(screen.getByLabelText('Subscribe')).toHaveFocus();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Submit' })).toHaveFocus();
  });

  it('Enter and Space activate a focused Button', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Apply</Button>);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Apply' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);

    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('Space toggles a focused Checkbox without a pointer', async () => {
    const user = userEvent.setup();
    render(<Checkbox label="Remember me" />);

    await user.tab();
    const checkbox = screen.getByLabelText('Remember me');
    expect(checkbox).toHaveFocus();
    expect(checkbox).not.toBeChecked();

    await user.keyboard(' ');
    expect(checkbox).toBeChecked();

    await user.keyboard(' ');
    expect(checkbox).not.toBeChecked();
  });

  it('Escape closes an open Dialog and returns focus to its trigger', async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open details</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Worker details</DialogTitle>
          </DialogHeader>
          <Button>Inside</Button>
        </DialogContent>
      </Dialog>,
    );

    const trigger = screen.getByRole('button', { name: 'Open details' });
    trigger.focus();
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it('keyboard focus stays inside an open Dialog (focus trap)', async () => {
    const user = userEvent.setup();
    render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm</DialogTitle>
          </DialogHeader>
          <Button>Yes</Button>
        </DialogContent>
      </Dialog>,
    );

    const dialog = await screen.findByRole('dialog');
    const yes = screen.getByRole('button', { name: 'Yes' });

    // Radix moves focus into the dialog on open; Tab cycles within it.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    expect(yes).toBeInTheDocument();
  });
});
