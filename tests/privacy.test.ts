import { describe, expect, it } from 'vitest';
import { isMilitary, withhold } from '../server/src/adapters/air/_privacy.ts';

describe('aircraft privacy', () => {
  it('shows military aircraft, by flag or by the US block', () => {
    expect(isMilitary({ hex: '480c1b', dbFlags: 1 })).toBe(true);
    expect(isMilitary({ hex: 'ae1234' })).toBe(true);
    expect(isMilitary({ hex: '484506' })).toBe(false);
    expect(withhold({ hex: '480c1b', dbFlags: 1, t: 'A332', ownOp: 'Royal Netherlands Air Force' })).toBeUndefined();
    expect(withhold({ hex: 'ae1234', flight: 'RCH123', ownOp: 'United States Air Force' })).toBeUndefined();
    expect(withhold({ hex: '480c1c', dbFlags: 1, t: 'CH47' })).toBeUndefined();
  });
  it('still hides PIA and LADD, anonymous tracks, ground vehicles, government, medical and unknown helicopters', () => {
    expect(withhold({ hex: '480c1b', dbFlags: 1 | 8 })).toBe('flag');
    expect(withhold({ hex: '484506', dbFlags: 4 })).toBe('flag');
    expect(withhold({ hex: '~1a2b3c' })).toBe('anonymous');
    expect(withhold({ hex: '480c1b', dbFlags: 1, category: 'C1' })).toBe('surface');
    expect(withhold({ hex: '484506', ownOp: 'Politie' , flight: 'POLICE1' })).toBe('medical');
    expect(withhold({ hex: '484506', flight: 'LIFE1' })).toBe('medical');
    expect(withhold({ hex: '484506', t: 'EC35' })).toBe('unknown rotorcraft');
    expect(withhold({ hex: '484506', t: 'A320', flight: 'TRA6123' })).toBeUndefined();
  });
});
