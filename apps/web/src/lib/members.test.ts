import { describe, expect, test } from 'bun:test';
import { matchesMember } from './members';

const ada = { user: { name: 'Ada Lovelace', email: 'ada@example.com' } };
const nameless = { user: { name: null, email: 'Grace@Example.com' } };

describe('matchesMember', () => {
  test('matches the name or the email, ignoring case', () => {
    expect(matchesMember(ada, 'LOVE')).toBe(true);
    expect(matchesMember(ada, 'ada@')).toBe(true);
    expect(matchesMember(nameless, 'grace@example')).toBe(true);
  });
  test('an empty query matches everyone', () => {
    expect(matchesMember(ada, '')).toBe(true);
    expect(matchesMember(nameless, '')).toBe(true);
  });
  test('rejects members matching neither', () => {
    expect(matchesMember(ada, 'grace')).toBe(false);
    expect(matchesMember(nameless, 'ada')).toBe(false);
  });
});
