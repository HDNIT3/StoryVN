import { describe, expect, it } from 'vitest';
import { escapeRegex } from './regex.util.js';

describe('literal search terms', () => {
  it.each(['[', '(', '.*', 'A+B', 'a\\b', '^name$', 'Tiên Hiệp', '${name}'])('matches %s literally', term => {
    const pattern = new RegExp(`^${escapeRegex(term)}$`, 'i');
    expect(pattern.test(term)).toBe(true);
    expect(pattern.test(`prefix${term}`)).toBe(false);
  });
});
