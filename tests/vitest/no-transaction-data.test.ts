import { describe, expect, it } from 'vitest';
import { isNoTransactionDataMessage, NO_TRANSACTION_DATA_TEXT, transactionDataState } from '../../src/features/guidance/noTransactionData';

describe('no-transaction-data guidance mapping', () => {
  it('has the exact English guidance text', () => {
    expect(NO_TRANSACTION_DATA_TEXT).toBe('This store has no transaction data yet. Import sales transactions to start.');
  });
  it('recognises the two backend 400 messages, also inside a longer text', () => {
    expect(isNoTransactionDataMessage('No eligible transaction items in the selected range')).toBe(true);
    expect(isNoTransactionDataMessage('A campaign requires a nonempty READY utility snapshot')).toBe(true);
    expect(isNoTransactionDataMessage('No eligible transaction items in the selected range. No automatic retry was sent.')).toBe(true);
    expect(isNoTransactionDataMessage('a campaign requires a NONEMPTY ready utility snapshot')).toBe(true);
  });
  it('does not claim missing data for other errors', () => {
    for (const text of ['', 'Could not create snapshot.', 'Snapshot not found', 'Invalid request fields', null, undefined]) expect(isNoTransactionDataMessage(text)).toBe(false);
  });
  it('derives the state from the first page of transactions', () => {
    expect(transactionDataState(undefined)).toBe('loading');
    expect(transactionDataState(null, true)).toBe('unknown');
    expect(transactionDataState({ totalElements: 0 })).toBe('none');
    expect(transactionDataState({ totalElements: 3 })).toBe('some');
  });
});
