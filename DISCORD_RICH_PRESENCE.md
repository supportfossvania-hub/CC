# Discord Rich Presence

`1544151002943590520` is the Civic Consequences Discord Application ID. It is
public identification for the application, not a bot token or password.

## One-time Discord setup

1. Open the Discord Developer Portal and select the application with that ID.
2. Open `Rich Presence` then `Art Assets`.
3. Upload the existing-art files below with these exact names:
   - `assets/discord-presence/cc-city.png` as `cc-city`
   - `assets/discord-presence/cc-tools.png` as `cc-tools`
4. Save the asset changes and leave the Discord desktop client running.

The supplied files are derived only from the existing Civic Consequences app
icon. Replace them with artist-provided PNGs later using the same asset keys;
the game code will automatically use the replacements.

## Presence modes

- `npm start` uses development presence: `Developing Civic Consequences`.
- `npm run start:release` uses normal presence: `Mayor of <town name>` and the
  live citizen count.

The presence is optional. If Discord is unavailable, Civic Consequences starts
and runs normally.
