import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/messages/en.json';
import MessageThread from '../MessageThread';
import type { Message } from '@/types';

// jsdom has no layout, so the real Virtuoso renders no rows. The mock renders every
// item it is given, and records the data and key function the wrapper passes in.
const virtuosoSpy = vi.hoisted(() => vi.fn());

vi.mock('react-virtuoso', async () => {
  const React = await import('react');
  return {
    Virtuoso: (props: {
      data: unknown[];
      computeItemKey: (index: number, item: unknown) => string;
      itemContent: (index: number, item: unknown) => React.ReactNode;
    }) => {
      virtuosoSpy(props);
      return React.createElement(
        'div',
        { 'data-testid': 'virtuoso' },
        props.data.map((item, index) =>
          React.createElement(
            'div',
            { key: props.computeItemKey(index, item), 'data-testid': 'row' },
            props.itemContent(index, item),
          ),
        ),
      );
    },
  };
});

const ME = 'user-me';
const OTHER = 'user-other';

function makeMessage(overrides: Partial<Message> & { id: string }): Message {
  return {
    conversationId: 'conv-1',
    senderId: OTHER,
    body: 'hello',
    createdAt: new Date().toISOString(),
    readAt: null,
    sender: { id: OTHER, firstName: 'Ana', lastName: 'Silva', avatar: null },
    ...overrides,
  } as unknown as Message;
}

function renderThread(props: Partial<React.ComponentProps<typeof MessageThread>> = {}) {
  const onSend = vi.fn();
  const result = render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <MessageThread
        messages={[]}
        conversationId="conv-1"
        onSend={onSend}
        currentUserId={ME}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { ...result, onSend };
}

describe('MessageThread rendering', () => {
  it('shows a placeholder when no conversation is selected', () => {
    renderThread({ conversationId: null });

    expect(screen.getByText('Select a conversation')).toBeInTheDocument();
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('shows an empty-state message when the conversation has no messages', () => {
    renderThread({ messages: [] });

    expect(screen.getByText('No messages yet. Start the conversation!')).toBeInTheDocument();
  });

  it('passes the full message list to the virtualised list', () => {
    const messages = Array.from({ length: 250 }, (_, i) =>
      makeMessage({ id: `m-${i}`, body: `message ${i}` }),
    );

    renderThread({ messages });

    const lastCall = virtuosoSpy.mock.calls.at(-1)![0];
    expect(lastCall.data).toHaveLength(250);
    expect(lastCall.data).toBe(messages);
  });

  it('keys each row by message id so rows stay stable when history changes', () => {
    const messages = [makeMessage({ id: 'a' }), makeMessage({ id: 'b' })];

    renderThread({ messages });

    const lastCall = virtuosoSpy.mock.calls.at(-1)![0];
    expect(lastCall.computeItemKey(0, messages[0])).toBe('a');
    expect(lastCall.computeItemKey(1, messages[1])).toBe('b');
  });

  it('renders one row per message with the message body', () => {
    const messages = [
      makeMessage({ id: '1', body: 'first message' }),
      makeMessage({ id: '2', body: 'second message', senderId: ME }),
    ];

    renderThread({ messages });

    const rows = screen.getAllByTestId('row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('first message')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('second message')).toBeInTheDocument();
  });

  it('shows a single date separator for consecutive messages on the same day', () => {
    const now = new Date();
    const messages = [
      makeMessage({ id: '1', createdAt: now.toISOString() }),
      makeMessage({ id: '2', createdAt: new Date(now.getTime() + 1000).toISOString() }),
    ];

    renderThread({ messages });

    expect(screen.getAllByRole('doc-subtitle')).toHaveLength(1);
    expect(screen.getByRole('doc-subtitle')).toHaveTextContent('Today');
  });

  it('shows a date separator when the day changes between messages', () => {
    const messages = [
      makeMessage({ id: '1', createdAt: '2020-01-05T10:00:00.000Z' }),
      makeMessage({ id: '2', createdAt: '2020-01-06T10:00:00.000Z' }),
    ];

    renderThread({ messages });

    expect(screen.getAllByRole('doc-subtitle')).toHaveLength(2);
  });

  it('labels each message with its sender and send time', () => {
    const messages = [makeMessage({ id: '1', senderId: OTHER })];

    renderThread({ messages });

    expect(
      screen.getByRole('article', { name: /^Message from Ana Silva at / }),
    ).toBeInTheDocument();
  });

  it("shows read status only on the current user's messages", () => {
    const messages = [
      makeMessage({ id: 'mine-read', senderId: ME, readAt: new Date().toISOString() }),
      makeMessage({ id: 'mine-sent', senderId: ME, readAt: null }),
      makeMessage({ id: 'theirs', senderId: OTHER }),
    ];

    renderThread({ messages });

    expect(screen.getByText('Read')).toBeInTheDocument();
    expect(screen.getByText('Sent')).toBeInTheDocument();
    expect(screen.getAllByText('Read')).toHaveLength(1);
    expect(screen.getAllByText('Sent')).toHaveLength(1);
  });

  it("renders the sender's avatar image when one is provided", () => {
    const messages = [
      makeMessage({
        id: '1',
        sender: { id: OTHER, firstName: 'Ana', lastName: 'Silva', avatar: '/ana.png' } as never,
      }),
    ];

    renderThread({ messages });

    expect(screen.getByRole('img', { name: "Ana Silva's avatar" })).toHaveAttribute(
      'src',
      '/ana.png',
    );
  });

  it('renders a default avatar placeholder when the sender has no avatar', () => {
    const messages = [makeMessage({ id: '1' })];

    renderThread({ messages });

    expect(screen.getByRole('img', { name: "Ana Silva's default avatar" })).toBeInTheDocument();
  });
});
