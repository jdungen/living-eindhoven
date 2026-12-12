# What's on: entries checked by hand

The local agendas (This is Eindhoven, Visit Helmond, Visit Oirschot, VisitBrabant) do not allow fetching or republishing
their events (see `../registry/whatson.json`). So the What's on layer shows what a person checked and entered here,
plus Ticketmaster where a key is set. It links to those agendas instead of copying them.

Put `.json` or `.csv` files in this folder (released with the app) or in the folder `WHATSON_DIR` points to on the
server (read every 15 minutes, no release needed). Files whose name starts with `_` or contains `example` are skipped;
`_template.csv` is the header to start from. A row that breaks a rule below is refused, with the reason in the server
log, and the rest still come in. Events that are over are left out by themselves; they can stay in the file.

| column | required | what |
|---|---|---|
| `id` | yes | your own id, unique in the file: letters, digits, `-`, `_` |
| `title` | yes | the event's name, as the organiser writes it |
| `start` | yes | `2027-01-09` (a day) or `2027-01-09T20:30`, Amsterdam time |
| `end` | no | same form; a day means "through that day". Enter each run of days separately if it is longer than half a year |
| `venue` | no | the venue's name |
| `address` | no | street and number (`Markt 1`). With a number it is looked up in the BAG and gets a pin when found exactly; a street alone is listed without a pin |
| `postcode` | no | `5701 RM`, makes the BAG look-up exact |
| `town` | yes | Eindhoven, Helmond, Oirschot, Spoordonk, Oostelbeers, Middelbeers or Westelbeers |
| `gemeente` | no | checked against the town |
| `lat`, `lon` | no | only when the organiser or venue gives them; then `coords_from` says who |
| `categories` | no | any of `kids`, `music`, `culture`, `sport`, separated by `;` |
| `price` | no | `free`, `paid`, an amount, or empty for unknown. Unknown is never shown as free |
| `status` | no | `scheduled` (default), `cancelled` or `postponed` |
| `url` | yes | https address of the page where the event is announced (organiser first, else the agenda) |
| `source_name` | yes | whose page that is |
| `checked` | yes | the day a person checked the entry against that page |

Only facts go in (name, time, place, price, link): no descriptions or pictures copied from an agenda.
