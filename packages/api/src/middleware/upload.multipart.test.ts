import { readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { handleMulterError, upload } from './upload.js';

const uploadConfig = await vi.hoisted(async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'api-upload-'));
  return { dir, maxFileSize: 1024 };
});
vi.mock('@/config/config.js', () => ({ config: { upload: uploadConfig } }));
vi.mock('@/services/storage.service.js', () => ({
  uploadFile: vi.fn(),
  getSignedDownloadUrl: vi.fn(),
}));
vi.mock('@/utils/image-processor.js', () => ({ processImage: vi.fn() }));
vi.mock('@/db.js', () => ({ db: {} }));

const { dir, maxFileSize } = uploadConfig;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

const app = express();
app.post('/portfolio', upload.single('image'), handleMulterError, (req, res) => {
  res.status(201).json({ filename: req.file?.filename });
});
const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  res.status(err.statusCode ?? 500).json({ message: err.message });
};
app.use(errors);

function send(bytes: Buffer, filename = 'photo.png', contentType = 'image/png') {
  return request(app).post('/portfolio').attach('image', bytes, { filename, contentType });
}

afterEach(async () => {
  for (const file of await readdir(dir)) await rm(path.join(dir, file));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('multipart image validation before the portfolio handler', () => {
  it.each([
    ['plain text', Buffer.from('not an image'), 'image/png', 'photo.png'],
    ['PNG declared as JPEG', png, 'image/jpeg', 'photo.jpg'],
    ['incomplete PNG signature', png.subarray(0, 4), 'image/png', 'photo.png'],
  ] as const)('rejects %s and removes staged files', async (_, bytes, type, name) => {
    await send(bytes, name, type).expect(400);
    expect(await readdir(dir)).toEqual([]);
  });

  it('enforces the configured byte limit on multipart data and removes partial writes', async () => {
    const oversized = Buffer.concat([png, Buffer.alloc(maxFileSize + 1 - png.length)]);
    const res = await send(oversized).expect(400);
    expect(res.body.message).toMatch(/file too large/i);
    expect(await readdir(dir)).toEqual([]);
  });

  it('stores repeated uploads under distinct bounded names inside the upload directory', async () => {
    const original = '../profile !' + 'a'.repeat(90) + '.PNG';
    const first = await send(png, original).expect(201);
    const second = await send(png, original).expect(201);
    const names = [first.body.filename, second.body.filename];
    expect(names[0]).not.toBe(names[1]);
    expect((await readdir(dir)).sort()).toEqual(names.sort());
    for (const name of names) {
      expect(name).toMatch(/^[a-zA-Z0-9_-]{1,60}-[0-9a-f]{16}\.png$/);
      expect(await readFile(path.join(dir, name))).toEqual(png);
    }
  });
});
