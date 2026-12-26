import { describe, expect, it } from 'vitest';
import { labelSize, wrapName } from '../src/render/region-labels.ts';

/** every character is one unit wide */
const width = (text: string): number => [...text].length;

describe('wrapName', () => {
  it('keeps a name that fits on one line', () => {
    expect(wrapName('Moria', 10, width)).toEqual(['Moria']);
  });

  it('breaks at a space and fills the first line', () => {
    expect(wrapName('Wüste des Todes', 10, width)).toEqual([
      'Wüste des',
      'Todes',
    ]);
  });

  it('shortens a single word that is too long', () => {
    expect(wrapName('Himmelsspitze', 8, width)).toEqual(['Himmels…']);
  });

  it('never needs a third line', () => {
    expect(wrapName('Tal der sehr alten Träume', 9, width)).toEqual([
      'Tal der',
      'sehr alt…',
    ]);
  });

  it('does not split a surrogate pair', () => {
    expect(wrapName('🐉🐉🐉🐉', 3, width)).toEqual(['🐉🐉…']);
  });
});

describe('labelSize', () => {
  it('shrinks with the map below zoom 1 and grows slower above it', () => {
    expect(labelSize(0.5)).toBe(5.25);
    expect(labelSize(1)).toBe(10.5);
    expect(labelSize(4)).toBe(21);
  });
});
