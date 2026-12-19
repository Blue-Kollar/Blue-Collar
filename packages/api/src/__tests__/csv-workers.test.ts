import { EventEmitter } from 'node:events';
import express, { type ErrorRequestHandler, type Response } from 'express';
import multer from 'multer';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { importWorkersFromCsvController } from '@/controllers/csv-import.js';
import { exportWorkers } from '@/controllers/export.js';
import { escapeCsvField, streamCsvPaginated } from '@/utils/csv-writer.js';

const db = vi.hoisted(() => ({
  category: { findMany: vi.fn() },
  worker: { create: vi.fn(), findMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('@/db.js', () => ({ db }));
vi.mock('@/services/audit.service.js', () => ({ log: async () => {} }));

const app = express();
app.post(
  '/workers/import',
  multer().single('file'),
  (req, _res, next) => {
    Object.assign(req, { user: { id: 'admin' } });
    next();
  },
  importWorkersFromCsvController,
);
app.get('/export/workers', exportWorkers);
const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  res.status(err.statusCode ?? 500).json({ message: err.message });
};
app.use(errors);

describe('worker CSV import', () => {
  beforeEach(() => {
    db.category.findMany.mockResolvedValue([{ id: 'cat' }]);
    db.$transaction.mockImplementation((operations) => Promise.all(operations));
  });

  it('preserves quoted records and returns the original row numbers in the HTTP summary', async () => {
    const csv = 'name,categoryId,bio\r\n"Li, Jo",cat,"line one\r\nline two"\r\n,cat,missing\r\n';
    const res = await request(app)
      .post('/workers/import')
      .attach('file', Buffer.from(csv), 'workers.csv')
      .expect(201);

    expect(res.body).toMatchObject({
      status: 'success',
      code: 201,
      data: { imported: 1, failed: 1, errors: [{ row: 3, reason: 'name is required' }] },
    });
    expect(db.worker.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: 'Li, Jo',
        bio: expect.stringMatching(/^line one\r?\nline two$/),
        curatorId: 'admin',
      }),
    });
  });

  it('rejects excessive record counts even when the file fits the byte limit', async () => {
    // Invalid records still count toward the limit. Keep one valid row to distinguish
    // a row limit error from the ordinary "no workers imported" response.
    const csv = 'name,categoryId\nJo,cat\n' + ',cat\n'.repeat(100_000);
    const res = await request(app)
      .post('/workers/import')
      .attach('file', Buffer.from(csv), 'workers.csv');
    expect([400, 413]).toContain(res.status);
    expect(res.body.message).toMatch(/too many rows|row limit|maximum.*rows/i);
    expect(db.worker.create).not.toHaveBeenCalled();
  });
});

describe('worker CSV export', () => {
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1'])(
    'prefixes spreadsheet expressions with an apostrophe for %j',
    (value) => {
      expect(escapeCsvField(value).replace(/^"|"$/g, '')).toBe("'" + value);
    },
  );

  it('waits for the response to drain before fetching another page', async () => {
    const output = Object.assign(new EventEmitter(), {
      setHeader: vi.fn(),
      write: vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false).mockReturnValue(true),
      end: (done: () => void) => done(),
    });
    const fetchPage = vi.fn(async (skip: number) => (skip === 0 ? ['Jo'] : []));
    const finished = streamCsvPaginated(
      output as unknown as Response,
      'workers.csv',
      ['Name'],
      fetchPage,
      1,
      (name) => [name],
    );
    await vi.waitFor(() => expect(output.listenerCount('drain')).toBe(1));
    expect(fetchPage).toHaveBeenCalledTimes(1);
    output.emit('drain');
    await expect(finished).resolves.toBe(1);
    expect(fetchPage).toHaveBeenLastCalledWith(1);
  });

  it('streams a full page and a final partial page with safe quoted names', async () => {
    const worker = {
      id: 'w',
      name: 'Jo',
      isActive: true,
      isVerified: false,
      category: { name: 'Painting' },
      createdAt: new Date(0),
    };
    db.worker.findMany
      .mockResolvedValueOnce(Array.from({ length: 1000 }, (_, i) => ({ ...worker, id: String(i) })))
      .mockResolvedValueOnce([{ ...worker, name: '=SUM(1,2)' }]);

    const res = await request(app)
      .get('/export/workers?format=csv')
      .expect('Content-Type', /text\/csv/)
      .expect('Content-Disposition', /workers\.csv/)
      .expect(200);
    expect(db.worker.findMany).toHaveBeenCalledTimes(2);
    expect(db.worker.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ skip: 1000, take: 1000 }),
    );
    const lines = res.text.trimEnd().split(/\r?\n/);
    expect(lines).toHaveLength(1002);
    expect(lines[0]).toBe('ID,Name,Email,Phone,Active,Verified,Category,Created At');
    expect(lines[1000]).toMatch(/^999,Jo,/);
    expect(lines[1001]).toContain(`w,"'=SUM(1,2)",`);
  });
});
