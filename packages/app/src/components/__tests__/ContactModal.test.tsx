import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/en.json';
import ContactModal from '../ContactModal';

vi.mock('@/hooks/queries', () => ({
  useSendContactRequest: () => ({
    mutateAsync: vi.fn().mockResolvedValue(undefined),
  }),
}));

function renderModal() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ContactModal workerId="worker-1" workerName="Ana Silva" />
    </NextIntlClientProvider>,
  );
}

describe('ContactModal dialog behaviour', () => {
  it('opens an accessible dialog labelled by its title when the trigger is clicked', async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByRole('button', { name: 'Contact Ana Silva' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Contact Ana Silva');
    expect(dialog).toHaveAccessibleDescription('Send a message to get in touch.');
  });

  it('moves focus into the dialog when it opens', async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByRole('button', { name: 'Contact Ana Silva' }));

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it('keeps Tab focus trapped inside the dialog', async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByRole('button', { name: 'Contact Ana Silva' }));
    const dialog = await screen.findByRole('dialog');

    for (let i = 0; i < 10; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it('closes when Escape is pressed', async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByRole('button', { name: 'Contact Ana Silva' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('restores focus to the trigger after the dialog closes', async () => {
    const user = userEvent.setup();
    renderModal();

    const trigger = screen.getByRole('button', { name: 'Contact Ana Silva' });
    await user.click(trigger);
    await screen.findByRole('dialog');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
