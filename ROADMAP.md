# Roadmap

Working notes on what is left and what to revisit. Newest decisions are in the commit history.

## To revisit

- **Severe outlook: how it works.** Requested 1 Jan 2027, with no specifics yet; ask what should change
  before redesigning. What exists today:
  - Alerts screen, "Outlooks" section: SPC severe risk (with tornado, wind, hail probabilities), WPC
    excessive rainfall, and fire weather, for the place shown, each day ahead.
  - Layers, "Severe outlook": today's (Day 1) risk areas on the map, with active watches and
    mesoscale discussions. Days 2 and later are not on the map.
  - Nothing on the opening screen says an outlook applies to the place; it is only in the Alerts screen.
- **Storm path bands.** Width follows NWS WarnGen's default polygon and the mean tracking error in
  Johnson et al. (1998). The figures came from search excerpts, not the papers themselves; confirm
  against the sources if they become readable.
- **Sky icon thresholds.** 25 / 50 / 87 percent daylight cloud cover, thin high cloud counted at
  half, precipitation if it falls in two or more daylight hours, fog if it lasts half the day. Adjust
  if icons disagree with what is seen.
- **Rotation flags on storm cells.** A flag raises a cell's marker only at 45 dBZ or more (40 for the
  vortex signature). Chosen to cut false alarms; not calibrated.
- **Layers menu structure.** In the redesign, show layers that depend on another as a sub-category
  under it (for example "Future radar by type" and the radar view choice under Radar). The menu
  already records which layer requires which, so this is a display change.
- **Wind flow: appearance.** Requested 2 Jan 2027, with no specifics yet; ask what should change
  before restyling. Candidates: streak color and brightness, length and fade, density, speed, how
  strong wind is marked, and how it reads over radar and satellite. Fits with the interface redesign.
- **Wind flow tuning.** Reports older than 90 minutes are ignored; each map point averages airports
  within about 130 km (bell-curve weights, 70 km wide); streak speed rises with wind speed to the
  0.6 power; gold marks 25 mph or more. All are judgment calls. Gold streaks were not seen live.
- **Map keys and screen space.** The satellite, totals, and forecast-by-type keys each add height to
  the timeline panel. Fold them into the interface redesign.
- **Model picker: confirm on the phone.** The forecast service refuses the build machine, so how it
  answers a request for one named model (plain or model-tagged variable names, whether 15-minute
  data comes back, how far each model reaches) was handled for every case but never seen live.
  Check each model once on the phone; a model that shows "no forecast for this place" or odd gaps
  is the sign something differs from what was assumed.
- **Forecast service checks.** Open-Meteo rate-limits the build machine, so the day tiles, hourly
  icons, UV, sun times, and snowfall were verified on the phone or with saved data, not live here.

## Known limits found in the 1 Jan 2027 bug review (not fixed)

- **Very small phones** (about 375 x 548, iPhone SE size): with a map key and the alert banner both
  showing, the round buttons are partly covered by the screen buttons. Larger phones are clear.
- **Landscape on a phone** is not laid out: the bottom panel and day strip cover most of the map.
- **Outside the United States** the place has no NWS time zone, so times show in Central time, and
  conditions and alerts are unavailable (stated on screen). The app is scoped to the lower 48.
- **A location error followed by a later fix** now switches from home to the phone's position;
  reasoned from the code, not reproduced.

## Remaining features, in order

1. Interface redesign (attractive, functional, high-tech heads-up-display feel; original design)
2. Installable and offline behavior

## Ideas raised but not scheduled

- Let the model choice also drive the day tiles and hourly icons (today they stay on the blend)
- Wind flow from a forecast model, so it can follow the timeline (today it is current reports only)
- Wind flow over water and mountains, where airports are sparse and the field is empty or smoothed
- Precipitation type on observed radar (the source colors only forecast frames by type)
- Forecast precipitation totals on the map (none found without a key; the Forecast screen has point totals)
- Tap the map for the precipitation total at a point
- Days 2 and 3 of the severe outlook on the map
- Plain base velocity for single-site radar (the source had only storm-relative velocity)
- Glossary for forecast-discussion abbreviations
- Renaming favorites
- Collapsing the four screen buttons into one menu; collapsible day strip and timeline
- Push notifications for alerts (needs a server, which the project has so far avoided)
