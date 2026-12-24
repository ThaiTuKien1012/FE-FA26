import assert from 'node:assert/strict';
import { test } from 'node:test';
import { f05Api } from '../src/features/f05/f05.api';
import { readSubmissionStatus } from '../src/features/f05/f05.submission-status';
import { efimRequestFixture, payload } from './f05.fixtures';

const pending = { requestKey: payload.requestKey, snapshotId: 2 };
const scope = { user: 'usr-12', store: 1, day: '2026-12-20' };
const row = (requestId: number, overrides: Partial<ReturnType<typeof efimRequestFixture>> = {}) =>
  ({ ...efimRequestFixture(), requestId, requestedBy: 12, createdAt: '2026-12-20T01:00:00Z', ...overrides });

test('quota checks all statuses and counts only distinct requests from the authenticated user on the Store day', async t => {
  const pages = [
    [row(10, { status: 'FAILED' }), row(9, { status: 'RUNNING' }), row(8, { requestedBy: 13 }), row(7, { storeId: 2 })],
    [row(9), row(6, { createdAt: '2026-12-19T17:00:00Z', status: 'PENDING' })],
  ];
  const list = t.mock.method(f05Api, 'listRequests', async (page: number, pageSize: number) =>
    ({ items: pages[page], page, pageSize, totalElements: 22 }));
  const result = await readSubmissionStatus(scope.user, scope.store, scope.day, null, new AbortController().signal);
  assert.deepEqual(result, { limitReached: true, accepted: null });
  assert.equal(list.mock.callCount(), 2);
});

test('earlier days, other actors and an incomplete Store picture never certify an exhausted quota or a pending submission', async t => {
  t.mock.method(f05Api, 'listRequests', async (page: number, pageSize: number) => ({
    items: [row(5, { snapshotId: 3 }), row(4, { requestedBy: 11 }), row(3, { createdAt: '2026-12-19T16:59:59Z', requestKey: 'different' })],
    page, pageSize, totalElements: 3,
  }));
  const result = await readSubmissionStatus(scope.user, scope.store, scope.day, pending, new AbortController().signal);
  assert.deepEqual(result, { limitReached: false, accepted: null });
});

test('recovery finds the exact saved request on a later history page without using POST', async t => {
  const created = row(2, { createdAt: '2026-12-19T08:00:00Z', status: 'FAILED' });
  const send = t.mock.method(f05Api, 'createRequest', async () => { throw new Error('A recovery must not send a POST'); });
  t.mock.method(f05Api, 'listRequests', async (page: number, pageSize: number) => ({
    items: page === 0 ? [row(5, { snapshotId: 3 }), row(4, { requestedBy: 11 })] : [created],
    page, pageSize, totalElements: 21,
  }));
  const result = await readSubmissionStatus(scope.user, scope.store, scope.day, pending, new AbortController().signal);
  assert.equal(result.accepted, created);
  assert.equal(send.mock.callCount(), 0);
});

test('opening F05 does not scan past an older history page when there is no pending request', async t => {
  const list = t.mock.method(f05Api, 'listRequests', async (page: number, pageSize: number) => ({
    items: [row(4, { requestedBy: 11, createdAt: '2026-12-19T16:59:59Z' })], page, pageSize, totalElements: 200,
  }));
  const result = await readSubmissionStatus(scope.user, scope.store, scope.day, null, new AbortController().signal);
  assert.deepEqual(result, { limitReached: false, accepted: null });
  assert.equal(list.mock.callCount(), 1);
});

test('aborted status reads ignore a late accepted response', async t => {
  const controller = new AbortController();
  t.mock.method(f05Api, 'listRequests', async (page: number, pageSize: number) => {
    controller.abort();
    return { items: [row(2)], page, pageSize, totalElements: 1 };
  });
  await assert.rejects(readSubmissionStatus(scope.user, scope.store, scope.day, pending, controller.signal), { name: 'AbortError' });
});
