import { describe, expect, it, vi } from 'vitest';
import { ChannelRegistry } from './channels/channel-registry.js';
import { createNotificationService } from './notification.service.js';
import type { NotificationChannel } from './channels/notification-channel.js';

function channel(
  name: string,
  send: NotificationChannel['send'],
  shouldSend = vi.fn().mockReturnValue(true),
): NotificationChannel {
  return { name, shouldSend, send };
}

function makeService(registry: ChannelRegistry) {
  const repo = {
    findPreferences: vi.fn().mockResolvedValue(null),
    createNotification: vi.fn().mockResolvedValue({ id: 'notification-1' }),
    createNotifications: vi
      .fn()
      .mockResolvedValue([{ id: 'notification-1' }, { id: 'notification-2' }]),
    findNotificationById: vi.fn().mockResolvedValue({ id: 'notification-1' }),
  };
  return {
    service: createNotificationService({
      notificationRepository: repo as any,
      channelRegistry: registry,
    }),
    repo,
  };
}

describe('notification channel isolation', () => {
  it('continues to later adapters when an earlier adapter fails and records each outcome', async () => {
    const email = channel('email', vi.fn().mockRejectedValue(new Error('mail unavailable')));
    const push = channel(
      'push',
      vi.fn().mockResolvedValue({ channel: 'push', status: 'sent', sentAt: new Date() }),
    );
    const { service, repo } = makeService(new ChannelRegistry([email, push]));

    await expect(
      service.dispatchNotification({
        userId: 'user-1',
        type: 'system',
        title: 'Update',
        message: 'Channel failure test',
        channels: ['email', 'push'],
      }),
    ).resolves.toBeUndefined();

    expect(repo.createNotification).toHaveBeenCalledOnce();
    expect(push.send).toHaveBeenCalledOnce();
    await expect(service.getDeliveryLog('notification-1')).resolves.toEqual([
      expect.objectContaining({ channel: 'email', status: 'failed', error: 'mail unavailable' }),
      expect.objectContaining({ channel: 'push', status: 'sent' }),
    ]);
  });

  it('keeps batch delivery moving after an adapter fails for the first notification', async () => {
    const emailSend = vi
      .fn()
      .mockRejectedValueOnce(new Error('first message failed'))
      .mockResolvedValue({ channel: 'email', status: 'sent', sentAt: new Date() });
    const email = channel('email', emailSend);
    const { service, repo } = makeService(new ChannelRegistry([email]));

    await expect(
      service.dispatchNotifications([
        {
          userId: 'user-1',
          type: 'system',
          title: 'First',
          message: 'Batch first',
          channels: ['email'],
        },
        {
          userId: 'user-2',
          type: 'system',
          title: 'Second',
          message: 'Batch second',
          channels: ['email'],
        },
      ]),
    ).resolves.toBeUndefined();

    expect(repo.createNotifications).toHaveBeenCalledOnce();
    expect(emailSend).toHaveBeenCalledTimes(2);
  });
});
