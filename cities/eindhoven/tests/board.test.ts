import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { draw, onStand, parseBoard } from '../adapters/air/board.ts';

// the airport's board as read on 10-12-2026 at about 09:50 local time (only the flight links are kept)
const page = (n: string) => readFileSync(new URL(`./fixtures/board-${n}.html`, import.meta.url), 'utf8');
const rows = [...parseBoard(page('arr'), 'arr'), ...parseBoard(page('dep'), 'dep')];
const at = (iso: string) => onStand(rows, Date.parse(iso)).map((p) => `${p.arr?.flight ?? '-'} > ${p.dep?.flight ?? '-'}`).sort();

describe('Eindhoven Airport board', () => {
  it('reads flights, times and status from the page', () => {
    expect(rows.filter((r) => r.dir === 'arr').length).toBe(30); expect(rows.filter((r) => r.dir === 'dep').length).toBe(30);
    const otp = rows.find((r) => r.key === 'W43071_OTP-EIN-2026-12-10')!;
    expect(otp).toMatchObject({ airline: 'W4', num: 3071, city: 'Bucharest OTP', other: 'OTP', landed: true });
    expect(otp.est).toBe(Date.parse('2026-12-10T07:35:00Z'));
    const bud = rows.find((r) => r.key === 'W62272_EIN-BUD-2026-12-10')!;
    expect(bud.sched).toBe(Date.parse('2026-12-10T08:30:00Z')); expect(bud.est).toBe(Date.parse('2026-12-10T09:30:00Z')); expect(bud.status).toBe('Go To Gate');
    expect(rows.find((r) => r.key === 'W64326_EIN-SOF-2026-12-10')!.departed).toBe(true);
  });

  it('puts an aircraft on the apron from landing to its next departure', () => {
    // 09:52: the Budapest turn has landed and waits for its return; the Belgrade flight's aircraft was here already
    expect(at('2026-12-10T08:52:00Z')).toEqual(['- > W6 4072', 'W6 2271 > W6 2272']);
    // 13:30: Katowice landed late (13:15 for a 12:40 arrival) and still pairs with its 13:15 return
    expect(at('2026-12-10T12:30:00Z')).toContain('W6 1071 > W6 1072');
    expect(at('2026-12-10T12:30:00Z')).not.toContain('FR 9939 > FR 9940');
  });

  it('keeps evening arrivals overnight', () => {
    expect(at('2026-12-11T03:00:00Z')).toEqual(['HV 5106 > -', 'HV 6216 > -', 'HV 6366 > HV 6651', 'OR 3752 > -']);
  });

  it('draws each on its own stand, and keeps it there', () => {
    const now = Date.parse('2026-12-10T12:30:00Z'), a = draw(onStand(rows, now), now), b = draw(onStand(rows, now + 60e3), now + 60e3);
    expect(new Set(a.map((e) => e.props.stand)).size).toBe(a.length);
    expect(b.map((e) => [e.id, e.props.stand])).toEqual(a.map((e) => [e.id, e.props.stand]));
    expect(a[0]).toMatchObject({ kind: 'aircraft', basis: 'estimated', props: { onGround: true, parked: true } });
  });
});
