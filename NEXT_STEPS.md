# Proposed Development and Art Plan

This is a proposal, not approval to implement every feature listed here.
Finish and playtest one useful layer before adding the next. Sidewalk roads are
out of scope unless explicitly requested again.

## 1. Make the Current Town Coherent

Priority: current mechanics and readability, with no new major systems.

- Validate a small town, a growing town, and a busy town through save/reload.
- Test car queues at corners and intersections, home parking, shared destinations,
  demolished routes, and camera-edge cleanup. The current traffic work is not a
  complete traffic simulator, and police movement still uses a separate path.
- Make inspector explanations match actual unmet prerequisites, utility capacity,
  occupancy, business finances, and resident concerns.
- Consolidate duplicate tax controls into Finance in a later focused change.
- Keep warnings tied to real problems, not empty lots or arbitrary unhappiness.

Acceptance: a player can build a connected town, understand stalled development,
inspect affected residents, save it, and reload without losing state.

## 2. Essential Art for Existing Mechanics

These fill gaps in systems already present and offer the largest visual benefit.

| Priority | Art | Why |
| --- | --- | --- |
| P0 | Ordinary-road T-junction and four-way junction | Current intersections combine straight pieces and have incorrect markings. |
| P0 | Ordinary-road end cap and regional-road transition | Streets need clean ends and a consistent connection to the wider entrance road. |
| P0 | Shop exterior set | Commercial buildings currently rely on basic drawn placeholders. Start with a small grocer, cafe, and clothing shop. |
| P0 | Apartment exterior | High-density housing should read as apartments rather than a generic box. |
| P0 | Power station, basic water filter, sewage outfall, advanced treatment plant | Existing utility mechanics need recognizable facilities and an obvious intake/outfall orientation. |
| P1 | Distinct construction stages 3 and 4 | Four slots exist, but stages 2-4 currently share the same pixels. |
| P1 | Two or three additional house designs | Reduce repetition while retaining front/back and side correctness. |
| P1 | Industry variation | A small workshop, larger factory, and warehouse make employment areas readable. |
| P1 | Water edges: shoreline straights, corners, and small transitions | The repeating water texture currently ends in hard tile boundaries. |
| P1 | Clear status icons | Reuse the original visual language for power, water, sewage, access, and construction. |

Do not order all assets at once. First approve a road junction set and one
commercial building in an in-game contact sheet. Use that as the reference for
the next batch.

## 3. Give Residents More Useful Destinations

Proposed first additions: a small park and a lakeside picnic area or fishing spot.
They would turn existing leisure preferences into specific named destinations.

Existing shops can gain clearer purposes before new building systems are added:
groceries, cafes, clothing, and general supplies. Owners and shop names should be
persistent; residents should explain their visit in a short sentence.

Needed art: a park parcel, picnic area, path/entrance, seating, a small lakeside
platform if approved, and shop variants. Pedestrians require real walk sprites
with agreed directions and animation frames.

Confirmation needed: which destinations to add, whether pedestrian movement is
in scope now, and whether these are placeable facilities or private businesses.

Acceptance: not everyone visits at once, the place is reachable, visits satisfy
a recorded need, and the resident can explain why they went.

## 4. Connect Shops and Factories

Proposed next economic layer: a clothing business can request industrial land,
open or contract with a factory, and retain an identifiable owner/company.

Before freight vehicles, implement orders, production capacity, wages, stock,
sales, and consequences of an unreachable or closed supplier. Noise should affect
nearby households, with complaints proportional to actual exposure.

Needed art: clothing shop, light factory, warehouse/loading frontage. Existing
delivery-truck artwork can be reused after its size and turning behavior pass
the traffic tests.

Confirmation needed: whether supply chains should be light and readable or a
more detailed management system. Avoid adding dozens of goods initially.

## 5. Expand Services Only When Their Consequences Exist

Suggested order after the core town is stable:

1. Clinic: connect illness and contaminated water to local treatment capacity.
2. Primary school: connect resident ages, places, education, and household needs.
3. Fire station: only after fire risk, incidents, access, and response exist.
4. Waste collection: only with a defined collection and disposal model.

Each needs authored building art, operating costs, staffing, service capacity,
clear inspection results, and meaningful tests. A decorative building alone
should not claim to solve the underlying problem.

Confirmation needed before each new service system. These expand gameplay scope.

## Art Handoff Specification

- Keep the supplied source art and export lossless PNGs with transparency.
- Define the logical footprint separately from the artwork canvas. A taller
  building may overhang its parcel without consuming extra ground tiles.
- Supply a ground anchor, frontage direction, entrance position, and intended
  tile footprint for each building. Mark which side shows the front door/garage.
- Use one agreed pixel scale per kit; do not assume all source images have the
  same dimensions or force tall art into a square.
- Road pieces must share carriageway width, line positions, and connection points.
  The currently supplied straight is 153 x 239; its corner is 619 x 606. Those
  are source dimensions, not a universal one-tile standard.
- For vehicles, define nose direction, ground contact, display length, and width.
- Provide a contact sheet showing all facings and states before integration.
- Verify every new road piece in all rotations, endpoints, T/cross connections,
  adjacent bends, and multiple zoom levels. Preview with the real renderer.
- If pieces do not match, report the mismatch and request the missing/corrected
  art. Do not paint a replacement or silently alter the artist's design.

## Work That Can Continue Without New Art

Save compatibility, scheduling and traffic edge cases, parking reservations,
grounded resident opinions, concise UI explanations, business accounting,
development prerequisites, performance, and regression coverage.

## Decisions to Confirm Later

The proposed art commission scope; park/lake destinations; pedestrian animation;
the depth of supply chains; each new public-service system; and any reintroduction
of sidewalks, larger roads, public transport, or broad lawmaking.

Bug fixes, cleanup, save migration, and verification of existing mechanics can
continue within the current authorization.
