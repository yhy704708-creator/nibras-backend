import { describe, expect, it } from 'vitest';
import { ALLOWED_STATEMENTS } from '../src/data/statements';
import fixture from './fixtures/frontend-statements.json';

const normalize = (value: string) => value.split(/\s+/).filter(Boolean).join(' ');

describe('statement allowlist', () => {
  it('covers every statement the frontend sends', () => {
    const missing = fixture.statements.filter((sql) => !ALLOWED_STATEMENTS.has(normalize(sql)));
    expect(missing).toEqual([]);
  });

  it('has no entry that only differs by whitespace', () => {
    const seen = new Set<string>();
    for (const sql of ALLOWED_STATEMENTS) {
      expect(seen.has(normalize(sql))).toBe(false);
      seen.add(normalize(sql));
    }
  });
});
