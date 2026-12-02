# Civic Consequences

A desktop city-building game with persistent residents, households, businesses,
utilities, municipal finances, and grounded resident dialogue.

## Run and Verify

```sh
npm install
npm start
npm test
npm run smoke
npm run preview:roads
npm run preview:traffic
```

The preview commands render the supplied artwork through the road helper and
the actual map renderer. Outputs go in `artifacts/`.

## Current Game

- Build ordinary two-lane roads, zone homes/shops/factories, and connect utilities.
- Inspect sites to see residents, ownership, construction, and service problems.
- Finance controls taxes and lending. Growth contains unlocks and upgrades.
- Residents retain identities, work, households, finances, needs, and history.
- Car trips have destinations, persistent motion, following checks, and parking.
- At 1x, one game minute takes three real seconds. Higher speeds accelerate the
  simulation; car animation uses a smaller multiplier.
- Play opens the city-file picker. Saves autosave during play.
- Developmental Testing is separate from normal city files.
- Escape opens the pause menu. Road placement supports dragging and Shift locking.

Sidewalk roads are removed. Old sidewalk streets load as normal roads without
breaking their network. Their original art is preserved in source files and the
cleanup archive. They are not offered as a build tool.

Normal-road T/cross junctions and several buildings still lack dedicated art.
Existing placeholders are documented in `NEXT_STEPS.md`; they are not finished
artwork. No AI-generated replacement art is part of this cleanup.

## Project Layout

- `src/core/`: constants, save migration, land, identifiers, utilities.
- `src/sim/`: residents, businesses, city systems, traffic, and grounded dialogue.
- `src/ui/`: canvas map rendering and interface panels.
- `electron/`: desktop lifecycle, save storage, local AI bridge, Discord presence.
- `ai/`: optional local dialogue adapter.
- `assets/`: runtime art plus retained original Aseprite sources.
- `tests/`: simulation regressions and fixtures.
- `tools/`: development branding, asset ingestion, and render previews.

## Optional Local Dialogue

```sh
python3 -m pip install -r ai/requirements-ai.txt
```

Dialogue always has a deterministic fallback. Optional model output is read-only,
validated against resident facts, and cannot change simulation state.

## Cleanup and Roadmap

See `CLEANUP_REPORT.md` for backup, removed components, and verification.
See `NEXT_STEPS.md` for the proposed development sequence and art requirements.
See `DISCORD_RICH_PRESENCE.md` for presence configuration.
