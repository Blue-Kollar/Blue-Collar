import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import pt from '@/messages/pt.json';

type Messages = Record<string, unknown>;

function leaves(value: Messages, prefix = ''): Map<string, string> {
  const result = new Map<string, string>();
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === 'object' && !Array.isArray(child)) {
      for (const [nestedKey, text] of leaves(child as Messages, path)) {
        result.set(nestedKey, text);
      }
    } else if (typeof child === 'string') {
      result.set(path, child);
    } else {
      throw new Error(`${path} must be a translation string`);
    }
  }
  return result;
}

function placeholders(message: string): string[] {
  return [...message.matchAll(/\{\s*([A-Za-z_][\w]*)\s*(?:[,}])/g)]
    .map((match) => match[1]!)
    .sort();
}

describe('translation completeness (#2002)', () => {
  const reference = leaves(en);

  it.each([
    ['es', es],
    ['fr', fr],
    ['pt', pt],
  ] as const)('%s has every nested English key and no extra keys', (_locale, messages) => {
    expect([...leaves(messages).keys()].sort()).toEqual([...reference.keys()].sort());
  });

  it.each([
    ['en', en],
    ['es', es],
    ['fr', fr],
    ['pt', pt],
  ] as const)('%s has no empty messages', (_locale, messages) => {
    expect([...leaves(messages)].filter(([, value]) => !value.trim())).toEqual([]);
  });

  it.each([
    ['es', es],
    ['fr', fr],
    ['pt', pt],
  ] as const)('%s preserves interpolation arguments', (_locale, messages) => {
    const translated = leaves(messages);
    for (const [key, source] of reference) {
      expect(placeholders(translated.get(key) ?? ''), key).toEqual(placeholders(source));
    }
  });
});
