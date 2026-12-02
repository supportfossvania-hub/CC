# Civic Consequences Development Direction

Read this direction before new Civic Consequences work. Current user instructions take precedence. See NEXT_STEPS.md for proposals that still need scope confirmation.

City Life Simulator is a persistent city-building, economic, and civic-management game. Its defining rule is that city systems should connect to actual residents, households, properties, workplaces, and businesses rather than operate as unrelated meters.

## Permanent Principles

1. Residents are persistent simulation objects with a stable identity, household, home, work, finances, education, health, happiness, interests, and history. Population always equals living residents currently in the city.
2. Housing capacity, occupancy, population, property ownership, business ownership, and employment are separate facts. The interface must never invent a person to fill an empty role.
3. Important outcomes need visible causes, affected people or places, possible remedies, and grounded explanations. Randomness may vary outcomes but must not replace causality.
4. Players can build prosperous, struggling, dense, suburban, commercial, industrial, regulated, permissive, safe, or poorly managed cities. Policy choices have conditional trade-offs, not predetermined moral answers.
5. Keep the current scope municipal and connected to existing simulation facts. Removed systems, including mature-policy mechanics, Civic Web, and sidewalk roads, must not reappear without explicit scope approval.
6. Growth introduces responsibilities as well as rewards. New density, services, laws, and transport systems must solve or create understandable city problems.
7. The map must visibly distinguish vacant, zoned, planned, constructing, completed, and abandoned property. Infrastructure placement needs preview, snapping, cancellation, and recovery from mistakes.
8. Resident comments, city-page posts, business reports, crime, and service outcomes must use authoritative simulation facts. Different wording can describe the same canonical point but cannot invent circumstances.
9. Simulation work runs at appropriate daily, weekly, or monthly intervals, never once per citizen per rendered frame. Deterministic fixtures cover large and extreme cities without waiting for natural growth.
10. Unlock tests cover one below, exactly at, and one above each threshold. Player-facing tests also verify visibility, lock text, price, selection, placement, and save/load persistence.

## Feature Gate

Before adding a major feature, document:

1. What gameplay it adds.
2. What decision the player makes.
3. Which existing systems it connects to.
4. Which residents, businesses, properties, or neighborhoods it affects.
5. How the player understands the outcome.
6. How it will be tested.
7. Why it belongs in the current development phase.

Road quality and hierarchy precede traffic. Real travel demand precedes public transport. Low- and high-density housing, utilities, ownership, household finances, employment, services, laws, neighborhoods, and land value should deepen through connected increments rather than feature count.
