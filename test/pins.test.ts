import { describe, expect, it } from 'vitest';

import { clampPinLabel, MAX_PIN_LABEL } from '../src/render/pins.ts';

describe('clampPinLabel', () => {
  it('keeps a short caption as it is', () => {
    expect(clampPinLabel('Fähre')).toBe('Fähre');
  });

  it('keeps the empty caption empty', () => {
    expect(clampPinLabel('')).toBe('');
  });

  it('keeps a caption of exactly the cap whole', () => {
    const full = 'a'.repeat(MAX_PIN_LABEL);
    expect(clampPinLabel(full)).toBe(full);
  });

  it('cuts a longer caption down to the cap', () => {
    const cut = clampPinLabel('b'.repeat(MAX_PIN_LABEL + 7));
    expect(cut).toHaveLength(MAX_PIN_LABEL);
    expect(cut).toBe('b'.repeat(MAX_PIN_LABEL));
  });
});
