/**
 * The place this build shows. Everything that names it lives in cities/<id>/; the engine reads it here.
 * CITY=<id> picks the folder (boston when unset). The browser bundle and the tests get the file inlined by
 * Vite (`__CITY__`); the server reads it from disk.
 */
export interface Pose { x: number; z: number; dist: number; az: number; tilt: number }
export type RunwayPair = [a: string, alat: number, alon: number, b: string, blat: number, blon: number];
/**
 * A short film over the live city that ends with it in a snow globe. Times are seconds from the start, positions metres in the local frame.
 * The camera follows `path`, then pulls back to the globe on its own, by as much as the window needs.
 */
export interface Film {
  /** [time, x, z, dist, az, tilt, metres above the ground it looks at] */
  path: [number, number, number, number, number, number, number][];
  /** [time, hour of the day] */
  hour: [number, number][];
  /** when snow starts to fall, and when it has settled */
  snow: [number, number];
  /** when lights in the trees start to come on, when they have reached everywhere, and the x and z they spread from */
  lights: [number, number, number, number];
  /** optional: a sleigh from one point to another, [x, z, height], and how much larger than life it is */
  sleigh?: { from: [number, number, number]; to: [number, number, number]; at: [number, number]; size: number };
  /** what the globe holds, the bearing and tilt it is seen at, and when the camera starts to pull back and arrives */
  globe: { x: number; z: number; r: number; az: number; tilt: number; at: [number, number] };
  /** optional: the globe the film begins on, and when the glass starts to fade and has gone. The path's rows start after 0 then. */
  open?: { x: number; z: number; r: number; az: number; tilt: number; at: [number, number] };
  /** captions: [from, to, words] */
  say: [number, number, string][];
  /** the greeting over the globe; the city's own title is on its plate */
  end: string;
}
export interface City {
  /** format of this file; the engine refuses one it does not know */
  v: 1;
  /** folder name: lowercase letters, digits and hyphens */
  id: string;
  /** "Boston" */
  name: string;
  /** "Living Boston" */
  title: string;
  /** the wider area in words, "Greater Boston" */
  region: string;
  description: string;
  /** IANA time zone the city keeps */
  tz: string;
  /** origin of the local metric frame: x east and z south of here, in metres */
  center: { lat: number; lon: number };
  /** what is baked and what feeds are clipped to */
  bounds: { south: number; west: number; north: number; east: number };
  /** where ships are followed: [south, west, north, east]. Left out, the bounds are used. */
  sea?: [number, number, number, number];
  /** where aircraft are asked for: a point and a radius in nautical miles. Left out, the centre and 40. */
  air?: { lat: number; lon: number; nm: number; /** show military aircraft (they are public ADS-B; hidden unless true) */ military?: boolean };
  /** the main airport, for runway use and for telling an arrival from an overflight */
  airport?: {
    icao: string; iata: string; name: string; lat: number; lon: number;
    /** height drawn for aircraft on the ground here, metres */
    groundM?: number;
    /** GPS height minus sea-level height here (geoid undulation), metres */
    geoidM?: number;
    /** threshold coordinates of each runway's two ends (OurAirports publishes them) */
    runways?: RunwayPair[];
    /** where airliners stand: name, latitude, longitude and the heading of a parked aircraft, the first used first.
     * With these, an arrival that leaves the receivers' view on the ground is shown at a stand until it is seen again. */
    stands?: [string, number, number, number][];
  };
  /**
   * Transit agencies that publish GTFS-realtime vehicle positions. Each becomes a feed named transit-<id>, with no code:
   * the engine reads `vehicles` every 15 seconds and `gtfs` (the agency's static GTFS zip) once a day for route names.
   * Each needs a source record of that name in the city's registry.
   */
  transit?: { id: string; name: string; vehicles: string; gtfs?: string }[];
  /**
   * How leaves and grass follow the year. "north" is a northern temperate city, tuned on Boston, and is what a city gets
   * when this is left out. "south" is the same calendar six months on. "evergreen" has no seasons: trees stay in leaf and
   * grass stays green.
   */
  seasons?: 'north' | 'south' | 'evergreen';
  /** how the roads are drawn where the place differs from the default: the share of simulated cars on streets, main roads
   * and motorways (1 is the default), and the colour of the centre line (yellow by default) */
  roads?: { cars?: [number, number, number]; centre?: 'yellow' | 'white' };
  /** a public register of land parcels the data layer can draw: 'pdok' is the Dutch cadastral map */
  parcels?: 'pdok';
  /** a public register where one home is looked up by hand, such as a register of assessed values: a building card with
   * an address and homes gets a button that copies the address and opens the register, with the note shown as it goes. Nothing is
   * fetched from the register by the app. */
  lookup?: { label: string; url: string; note: string };
  /** how numbers and times are written: "us" (the default) is °F, mph, feet and a 12-hour clock with the month first;
   * "metric" is °C, km/h, metres and a 24-hour clock with the day first. The words stay English either way. */
  units?: 'us' | 'metric';
  /** languages the page is offered in, the one the engine is written in first: ['en', 'nl']. Each has its list of texts in
   * static/lang/<language>.json (see web/src/ui/lang.ts), and a button changes between them. Left out, there is no button. */
  languages?: string[];
  /** Optional regional building finish; changes procedural materials, not the measured geometry. */
  buildingFinish?: 'dutch-brick';
  /** the station whose next departures the film page shows when the 3D city cannot run: the id /api/predictions takes
   * ("eindhoven-centraal") and its name as shown. Left out, that page shows weather and road closures only. */
  departures?: { stop: string; name: string };
  view: { open: Pose; openPhone?: Pose };
  /** the Christmas film (X), see web/src/ui/film.ts; left out, there is no button */
  film?: Film;
  /** saved views offered under Places */
  places?: [string, Partial<Pose>][];
  labels?: {
    /** names drawn on water and other open ground: [name, x, z, most kilometres of camera distance it shows at] */
    water?: [string, number, number, number][];
    /** squares worth a label, as a regular expression on the name */
    squares?: string;
  };
  text?: {
    /** what the picture shown with a shared link (static/media/social.jpg, 1200 by 630) is of */
    picture?: string;
    searchHint?: string;
    /** where building shapes come from, inside the core model and outside it */
    buildingCore?: string; buildingRest?: string;
    form?: string;
    /** the Sources paragraph: strings, and [label, address] pairs for links */
    credits?: (string | [string, string])[];
    /** who runs this, and what it is not */
    standing?: string;
    /** the local name of the bike share, and of any layer in the Layers panel by its id */
    bikeshare?: string; layers?: Record<string, string>;
    /** UI words of the Layers panel in this city's language: English text -> local text */
    ui?: Record<string, string>;
    /** short paragraphs for About, on what else this city has to find */
    more?: string[];
  };
  /** The Layers panel: `groups` sorts layers under this city's own headings (heading -> layer ids, in order; layers left
   *  out are listed only while they have something to show), `quick` the layers pinned as switches on the map at first. */
  layers?: { groups?: Record<string, string[]>; quick?: string[] };
  /** where the code is, for the About panel */
  repo?: string;
  /** who made this city's site: shown as "by <name>" under the title and in About, linked when there is a `url` */
  by?: { name: string; url?: string };
  /** the address this city is published at. The signup form is shown only there (and on localhost), so a copy elsewhere does not carry it. */
  home?: string;
  /**
   * An email signup, shown in About and at the end of a tour. It is a plain form posted to `action` in a new tab, with one
   * field named `email` and, when `tag` is given, a hidden field named `tag`. `label` is the field's label, `note` a line
   * under it, and `credit` a [text, address] link to the service that sends the mail.
   */
  newsletter?: { action: string; label: string; tag?: string; note?: string; credit?: [string, string] };
  /** who made the engine this city is built on, as [name, address]: credited beside "Built on" under the title and in About */
  engineBy?: [string, string];
  /** false takes away the engine's own credit in About: "Built on Living Boston" and "Part of Living World" */
  credit?: boolean;
}

/** The engine's own credit, which every city shows in About unless its file says `"credit": false`. */
export const ENGINE = { title: 'Living Boston', repo: 'https://github.com/RealMithrandir/living-boston', world: ['Living World', 'https://world.pja.fyi'] as [string, string] };

declare const __CITY__: City | undefined;
// held in a name so the bundler does not take the paths below for assets to ship
const HERE = import.meta.url;

function read(): City {
  if (typeof __CITY__ !== 'undefined') return __CITY__;
  const p = (globalThis as any).process, fs = p?.getBuiltinModule?.('node:fs'), url = p?.getBuiltinModule?.('node:url');
  if (!fs || !url) throw new Error('The city file could not be read: this needs Node 20.19 or newer, or a Vite build.');
  const id = cityId(), f = url.fileURLToPath(new URL(`../cities/${id}/city.json`, HERE));
  if (!fs.existsSync(f)) throw new Error(`No city "${id}": ${f} is missing. Set CITY to a folder under cities/.`);
  return check(JSON.parse(fs.readFileSync(f, 'utf8')), id);
}

/** The folder under cities/ in use. */
export function cityId(): string {
  if (typeof __CITY__ !== 'undefined') return __CITY__.id;
  const p = (globalThis as any).process; let id = p?.env?.CITY;
  // the .env file is read later than this module, so look there for this one name
  if (!id) try { const fs = p?.getBuiltinModule?.('node:fs'), url = p?.getBuiltinModule?.('node:url'); id = /^\s*CITY\s*=\s*['"]?([a-z0-9-]+)/m.exec(fs.readFileSync(url.fileURLToPath(new URL('../.env', HERE)), 'utf8'))?.[1]; } catch { /* no .env */ }
  id ||= 'boston';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw new Error(`CITY must be lowercase letters, digits and hyphens, not "${id}"`);
  return id;
}

/** Say plainly what is wrong with a city file. */
export function check(c: any, id: string): City {
  const bad = (m: string): never => { throw new Error(`cities/${id}/city.json: ${m}`); };
  if (!c || typeof c !== 'object') bad('must hold one JSON object');
  if (c.v !== 1) bad(`"v" is ${JSON.stringify(c.v)}; this engine reads version 1`);
  if (c.id !== id) bad(`"id" is ${JSON.stringify(c.id)} but the folder is "${id}"`);
  for (const k of ['name', 'title', 'region', 'description', 'tz']) if (typeof c[k] !== 'string' || !c[k]) bad(`"${k}" is required`);
  const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi;
  if (!num(c.center?.lat, -90, 90) || !num(c.center?.lon, -180, 180)) bad('"center" needs lat and lon');
  const b = c.bounds ?? {};
  if (!num(b.south, -90, 90) || !num(b.north, -90, 90) || !num(b.west, -180, 180) || !num(b.east, -180, 180) || b.south >= b.north || b.west >= b.east) bad('"bounds" needs south < north and west < east');
  if (c.center.lat < b.south || c.center.lat > b.north || c.center.lon < b.west || c.center.lon > b.east) bad('"center" must lie inside "bounds"');
  try { new Intl.DateTimeFormat('en', { timeZone: c.tz }); } catch { bad(`"tz" is not a time zone name: ${c.tz}`); }
  if (!c.view?.open || !['x', 'z', 'dist', 'az', 'tilt'].every((k) => typeof c.view.open[k] === 'number')) bad('"view.open" needs x, z, dist, az and tilt');
  const web = (v: unknown) => { try { return typeof v === 'string' && new URL(v).protocol === 'https:'; } catch { return false; } };
  if (c.buildingFinish !== undefined && c.buildingFinish !== 'dutch-brick') bad('"buildingFinish" is "dutch-brick" when set');
  if (c.units !== undefined && c.units !== 'us' && c.units !== 'metric') bad('"units" is "us" or "metric"');
  if (c.departures !== undefined && !(typeof c.departures?.stop === 'string' && /^[\w.-]{1,40}$/.test(c.departures.stop) && typeof c.departures.name === 'string' && c.departures.name)) bad('"departures" needs a "stop" id (letters, digits, dots, dashes) and a "name"');
  if (c.by !== undefined && (typeof c.by?.name !== 'string' || !c.by.name || (c.by.url !== undefined && !web(c.by.url)))) bad('"by" needs a name, and its "url" must be an https address');
  if (c.engineBy !== undefined && !(Array.isArray(c.engineBy) && typeof c.engineBy[0] === 'string' && c.engineBy[0] && web(c.engineBy[1]))) bad('"engineBy" is [name, https address]');
  if (c.lookup !== undefined && !(typeof c.lookup?.label === 'string' && c.lookup.label && web(c.lookup.url) && typeof c.lookup.note === 'string')) bad('"lookup" needs a label, an https "url" and a note');
  if (c.home !== undefined && !web(c.home)) bad('"home" must be an https address');
  const ids = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string' && /^[\w:-]{1,40}$/.test(x));
  if (c.layers !== undefined && (typeof c.layers !== 'object' || (c.layers.groups !== undefined && !(typeof c.layers.groups === 'object' && Object.entries(c.layers.groups).every(([g, v]) => g && g.length <= 30 && ids(v)))) || (c.layers.quick !== undefined && !ids(c.layers.quick)))) bad('"layers" may hold "groups" (heading -> list of layer ids) and "quick" (list of layer ids)');
  if (c.repo !== undefined && !web(c.repo)) bad('"repo" must be an https address');
  const n = c.newsletter;
  if (n !== undefined && (!web(n?.action) || typeof n.label !== 'string' || !n.label || (n.tag !== undefined && !/^[a-z0-9-]+$/.test(n.tag)) || (n.credit !== undefined && !(Array.isArray(n.credit) && typeof n.credit[0] === 'string' && web(n.credit[1]))))) bad('"newsletter" needs an https "action" and a "label"; "tag" is lowercase letters, digits and hyphens; "credit" is [text, https address]');
  if (c.credit !== undefined && typeof c.credit !== 'boolean') bad('"credit" is true or false');
  if (c.seasons !== undefined && !['north', 'south', 'evergreen'].includes(c.seasons)) bad('"seasons" is "north", "south" or "evergreen"');
  if (c.film !== undefined) {
    const f = c.film ?? {}, nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((q) => typeof q === 'number' && Number.isFinite(q)), rows = (v: unknown, n: number) => Array.isArray(v) && v.length > 0 && v.every((q) => nums(q, n)) && v.every((q, i) => !i || q[0] > v[i - 1][0]);
    if (!rows(f.path, 7) || !rows(f.hour, 2)) bad('"film.path" is rows of [time, x, z, dist, az, tilt, height] and "film.hour" rows of [time, hour], each later than the one before');
    if (!f.path.every((k: number[]) => k[3] > 0)) bad('"film.path" needs a distance above 0 in every row');
    const g = f.globe ?? {}, sl = f.sleigh ?? {}, later = (v: unknown) => nums(v, 2) && (v as number[])[1] > (v as number[])[0];
    if (!nums([g.x, g.z, g.r, g.az, g.tilt], 5) || g.r <= 0 || !later(g.at) || g.at[1] <= f.path[f.path.length - 1][0]) bad('"film.globe" needs x, z, r, az, tilt and "at": [start, end], ending after the last row of the path');
    if (!later(f.snow) || !nums(f.lights, 4) || f.lights[1] <= f.lights[0]) bad('"film.snow" is [start, settled] and "film.lights" [start, end, x, z]');
    if (f.sleigh !== undefined && (!nums(sl.from, 3) || !nums(sl.to, 3) || !later(sl.at) || !(sl.size > 0))) bad('"film.sleigh" needs from, to, at and size');
    if (f.open !== undefined) { const o = f.open ?? {}; if (!nums([o.x, o.z, o.r, o.az, o.tilt], 5) || o.r <= 0 || !later(o.at) || o.at[1] >= g.at[0] || !(f.path?.[0]?.[0] > 0)) bad('"film.open" needs x, z, r, az, tilt and "at": [start, end] before the last globe, and a path that starts after 0'); }
    if (!Array.isArray(f.say) || !f.say.every((q: any) => Array.isArray(q) && q.length === 3 && later(q.slice(0, 2)) && typeof q[2] === 'string') || typeof f.end !== 'string') bad('"film.say" is rows of [from, to, words] and "film.end" the greeting');
  }
  return c as City;
}

export const CITY: City = read();
