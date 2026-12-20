import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import QRCodeModal from '@/components/QRCodeModal';
import QRCodeButton from '@/components/QRCodeButton';
import ShareWorkerButton from '@/components/ShareWorkerButton';

const openModal = vi.fn();
const closeModal = vi.fn();

vi.mock('@/context/ModalContext', () => ({
  useModal: () => ({ openModal, closeModal }),
}));
vi.mock('next-intl', () => ({
  useTranslations: () => (_key: string, values: { name: string }) =>
    `Share ${values.name} via QR code`,
}));
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div role="dialog">{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));
vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => <svg role="img" data-value={value} />,
}));

describe('worker profile QR and sharing', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens the QR modal with the worker profile URL', () => {
    render(<QRCodeButton workerName="Ada" workerId="worker-42" />);
    fireEvent.click(screen.getByRole('button', { name: 'Share Ada via QR code' }));

    expect(openModal).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'qr-worker-42',
        ariaLabel: "Share Ada's profile via QR code",
      }),
    );
    const modal = openModal.mock.calls[0][0].content;
    expect(modal.props.profileUrl).toBe(`${window.location.origin}/workers/worker-42`);
    expect(modal.props.workerName).toBe('Ada');
  });

  it('renders the profile URL as a QR code and offers a download', () => {
    render(
      <QRCodeModal
        isOpen
        onClose={vi.fn()}
        workerName="Ada"
        profileUrl="https://example.com/workers/42"
      />,
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('data-value')).toBe(
      'https://example.com/workers/42',
    );
    expect(screen.getByRole('button', { name: /download qr code/i })).toBeTruthy();
  });

  it('shares the same explicit profile URL through the native share API', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    render(
      <ShareWorkerButton
        workerName="Ada"
        category="Plumber"
        profileUrl="https://example.com/workers/42"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: "Share Ada's profile" }));
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'https://example.com/workers/42',
          title: expect.stringContaining('Ada'),
        }),
      ),
    );
    Reflect.deleteProperty(navigator, 'share');
  });
});
