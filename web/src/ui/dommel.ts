import type { Entity } from '../../../shared/model.ts';
import { LOCALE } from '../../../shared/units.ts';
import { h } from './dom.ts';

type Sample = { sourceTime: string; value: number };
type Reading = { status: 'unavailable' } | { status: 'current' | 'stale'; latest: Sample; comparison?: Sample };
const date = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const level = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });
const change = new Intl.NumberFormat(LOCALE, { signDisplay: 'always', maximumFractionDigits: 0 });
const formatSourceTime = (s: string) => date.format(new Date(s + 'Z')); // presentation only: retain the source's wall time
export const isDommel = (e?: Entity | null): e is Entity & { kind: 'gauge'; source: 'groundwater-dommel' } => e?.kind === 'gauge' && e.source === 'groundwater-dommel';

export async function dommelDetail(box: HTMLElement, id: string, live: boolean, still: () => boolean) {
  const title = h('h3', { class: 'part' }, 'Gemeten waterstand');
  const message = h('p', { class: 'quiet', role: 'status' }, live ? 'Meting ophalen…' : 'Beschikbaar in de liveweergave.');
  box.replaceChildren(title, message);
  if (!live) return;
  const row = (name: string, val: string) => h('div', { class: 'row' }, h('dt', {}, name), h('dd', {}, val));
  try {
    const r = await fetch('/api/dommel-reading?station=' + encodeURIComponent(id), { signal: AbortSignal.timeout(16000) });
    if (!r.ok) throw new Error('not available');
    const d = await r.json() as Reading;
    if (!box.isConnected || !still()) return;
    if (d.status === 'unavailable') {
      message.textContent = 'Geen meting beschikbaar voor dit meetpunt. De brongrafiek staat hierboven.';
      return;
    }
    const rows = [row('Laatste meting', level.format(d.latest.value) + ' m NAP'),
      row('Meetmoment', formatSourceTime(d.latest.sourceTime) + ' (tijd uit brongrafiek)')];
    if (d.status === 'current' && d.comparison) {
      const cm = Math.round((d.latest.value - d.comparison.value) * 100);
      rows.push(row('Verschil', (cm ? change.format(cm) + ' cm' : 'minder dan 1 cm') + ' sinds ' + formatSourceTime(d.comparison.sourceTime)));
    }
    box.replaceChildren(title, h('dl', {}, ...rows),
      h('p', { class: 'note' }, d.status === 'stale' ? 'Verouderde meting. Dit is geen actuele stand.' : 'Dit is een meting, geen waterwaarschuwing.'));
  } catch {
    if (box.isConnected && still()) message.textContent = 'Meting nu niet beschikbaar. De brongrafiek staat hierboven.';
  }
}

