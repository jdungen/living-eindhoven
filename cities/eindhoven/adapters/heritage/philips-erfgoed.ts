import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import selection from '../../static/tours/tours.json' with { type: 'json' };

interface Monument { n: string; lat: number; lon: number; id: number; registered: string; place: string; built: string; oldUse: string; u: string }
const philips = selection.tours.find((t) => t.id === 'philips-erfgoed')!.stops as Monument[];
const SOURCE = 'heritage-eindhoven-philips';
export default defineAdapter({
  id: SOURCE,
  intervalMs: 86400e3,
  async poll(ctx) {
    // Serve the checked local selection; no external request or dependency at runtime.
    ctx.setEntities(philips.map((m) => ({
      id: `${SOURCE}:${m.id}`,
      kind: 'place',
      source: SOURCE,
      label: m.n,
      lat: m.lat,
      lon: m.lon,
      t: Date.parse(m.registered),
      basis: 'observed',
      props: { locatie: m.place, bouwperiode: m.built, vroeger: m.oldUse, rijksmonument: m.id, url: m.u },
    })));
  },
});
