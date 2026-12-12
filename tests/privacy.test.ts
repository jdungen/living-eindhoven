import { describe, expect, it } from 'vitest';
import { isMilitary, withhold } from '../server/src/adapters/air/_privacy.ts';

describe('aircraft privacy', () => {
  const mil = { hex: '47c9a1', dbFlags: 1, t: 'A332' }, usMil = { hex: 'ae1234' }, ladd = { hex: '484abc', dbFlags: 1 | 8 }, pia = { hex: '484abd', dbFlags: 4 };
  it('knows military by flag or by the US block', () => { expect(isMilitary(mil)).toBe(true); expect(isMilitary(usMil)).toBe(true); expect(isMilitary({ hex: '484abe' })).toBe(false); });
  it('withholds military unless the city shows it', () => { expect(withhold(mil)).toBe('military'); expect(withhold(usMil)).toBe('military'); expect(withhold(mil, { military: true })).toBeUndefined(); expect(withhold(usMil, { military: true })).toBeUndefined(); });
  it('always withholds PIA and LADD, military or not', () => { expect(withhold(ladd, { military: true })).toBe('flag'); expect(withhold(pia, { military: true })).toBe('flag'); });
  it('still withholds a government owner that is not military', () => { expect(withhold({ hex: '484abf', ownOp: 'POLITIE NEDERLAND' }, { military: true })).toBeUndefined(); expect(withhold({ hex: '484abf', ownOp: 'US CUSTOMS' }, { military: true })).toBe('government'); });
});
