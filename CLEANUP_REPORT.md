# Deep Cleanup - 2026-11-05

## Recovery

Full pre-cleanup workspace backup, including dependencies and original assets:

`/Users/kimcunningham/Downloads/wedontneedthis-cc/backups/civic-consequences-before-deep-clean-2026-11-05.tar.gz`

SHA-256:
`b0d23baafd8aac99c045776dc089e33ebde1fc494e2f9fda8111024971c52e0c`

The archive was successfully listed (2,401 entries). It backs up this workspace;
it does not claim to include external Electron user-data saves or the Windows PC.

Archived project material:
`/Users/kimcunningham/Downloads/wedontneedthis-cc/deep-clean-2026-11-05/`

That directory contains the old work/render experiments, staged downloads,
research outputs, disconnected map editor and Pico files, obsolete road crops,
sidewalk PNGs, unused construction copy, one-off replacement scripts, and old
audit documents. Original Aseprite source material also remains in the project.

## Removed and Simplified

- Entire sidewalk build tool, price, rendering variant, corner overlay pass,
  shoulder placement restrictions, and drag support.
- Old sidewalk streets migrate to ordinary roads. Their positions and network
  connections are retained. Removed selected tools reset to Inspect.
- Unknown build tools are rejected instead of creating arbitrary tile zones.
- 266 CSS selectors belonging to removed UI screens; 649 stylesheet lines.
- Disconnected dashboard/selection renderer, dead resident search/filter actions,
  unused road undo bookkeeping, and unused constants.
- Unreachable save-import/export UI actions and desktop IPC endpoints. Normal
  city slots, autosaving, loading, and Discord presence remain.
- Redundant font package dependency; directly bundled fonts and their license remain.
- Obsolete package commands and contradictory README instructions.
- Resident inspection clicks now open the existing resident conversation instead
  of setting a selection that no panel displayed.

## Preserved

Normal roads and original art; background branding; city simulation; named
residents and households; businesses; construction stages; utilities; taxes and
loans; policing; traffic; local dialogue; save compatibility; source art; reusable
asset-ingestion tools; and renderer previews.

## Verification

- `npm test`: simulation regression suite plus minute/midnight/save clock checks.
- `npm run smoke`: Electron menus, finance, saves, placement categories, layout,
  pause menu, and viewport checks.
- `npm run preview:roads` and `npm run preview:traffic`: supplied art renders.
- Desktop visual check: game loaded with normal roads and no sidewalk build tool.

This pass does not claim that every simulation edge case or visual placeholder
is resolved. In particular, authored T/cross road junctions, commercial/apartment
and utility art, distinct construction stages 3/4, and shoreline transitions
remain art gaps. See NEXT_STEPS.md for the proposed work and confirmation points.

Changes are in the local Mac workspace. No Windows deployment was performed.
