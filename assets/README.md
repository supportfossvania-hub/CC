# Asset Conventions

Preserve artist-supplied files. Use lowercase kebab-case names describing the
building, variant, and facing. Background branding variants remain installed.

## Active Artwork

- `roads/source-rendered/road-tile.png`: ordinary road straight, 153 x 239 pixels.
- `roads/source-rendered/road-corner.png`: ordinary corner, 619 x 606 pixels.
- `buildings/residential/`: front, back, left, and right house artwork.
- `buildings/industrial/`: factory facings and alternate side.
- `buildings/police/`: two supplied station views.
- `buildings/construction/`: four stage slots. Stages 2, 3, and 4 currently
  contain identical pixels; distinct Stage 3 and Stage 4 art is missing.
- `cars/`: five vehicle designs with east/west facings.
- `terrain/`: grass and water textures.
- `branding/`: background wordmark, logo, app icon, and macOS icon.
- `discord-presence/`: real-art presence images.
- `fonts/inter/`: bundled font files used directly by the stylesheet.

## Source and Archive

Original Aseprite files stay in `source/aseprite/`. They are source material,
not proof that an asset is integrated. Runtime references determine integration.

Sidewalk PNGs, obsolete road crops, duplicate compatibility copies, and old
rendering experiments were moved to:
`/Users/kimcunningham/Downloads/wedontneedthis-cc/deep-clean-2026-11-05/`

The game no longer implements sidewalk roads. See `../NEXT_STEPS.md` for
missing art and the proposed art handoff specification.
