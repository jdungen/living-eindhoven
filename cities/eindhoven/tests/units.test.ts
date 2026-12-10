import { describe, expect, it } from 'vitest';
import { airSpeed, altitude, HM, height, LOCALE, speed, temp } from '../../../shared/units.ts';

// Eindhoven schrijft metrisch en met een 24-uursklok, in het Engels: "Thursday 10 December", "10:31", "11° · Rain · southwest wind 21 km/h".
describe('metrische weergave van Eindhoven', () => {
  it('geeft graden Celsius, km/h en meters', () => {
    expect(temp(10.6)).toBe('11°');
    expect(temp(-2.4)).toBe('-2°');
    expect(speed(5.8)).toBe('21 km/h');
    expect(height(45.2)).toBe('45 m');
    expect(altitude(1234)).toBe('1,230 m');
    expect(airSpeed(72)).toBe('259 km/h');
  });
  it('schrijft de tijd met 24 uur en de dag voor de maand', () => {
    const t = Date.UTC(2026, 11, 10, 8, 5); // 9:05 in Eindhoven
    expect(new Date(t).toLocaleTimeString(LOCALE, { timeZone: 'Europe/Amsterdam', ...HM })).toBe('09:05');
    expect(new Date(Date.UTC(2026, 11, 10, 18, 31)).toLocaleTimeString(LOCALE, { timeZone: 'Europe/Amsterdam', ...HM })).toBe('19:31');
    expect(new Date(t).toLocaleDateString(LOCALE, { timeZone: 'Europe/Amsterdam', weekday: 'long', month: 'long', day: 'numeric' })).toBe('Thursday 10 December');
  });
});
