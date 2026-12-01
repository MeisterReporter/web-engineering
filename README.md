# web-engineering

## Project Decision
### Available Projects
- DB Train Watcher (A 3D representation of the german DB track network. Watch your train in travel in 3D.)
- ÖPNV Empire (Build your ÖPNV Empire on a piece of land gathered from real height data. Build Networks, Buildings etc. and test other players stability by attacking their empire with passengers.)
- In Browser Smoke Simulation (Simulate smoke and fire in realtime in your browser.)
- Anyquiz (A quiz sandbox, where any quizshow [from PietSmiet] can be created and played together.)
- AI Companion Webapp (I developed a smarthome AI Agent, which fulfills tasks more intelligent than e.g. Alexa, but it lacks a Companion App for configuration. mobile access and more.)

### What Project and why?
I choose the "ÖPNV Empire". Most other projects don't fit the required criteria exactly and don't earn a lot of bonus points. While the chosen projects should fit the required criteria and earns bonus points, due to requiring a backend (using NodeJS) having 3D graphics. If a component library like shadcn/ui fits the design needs further consideration.
The name is stupid but I like it.

### Style
The UI Design will be in a pixel art style, with hand crafted icons, interfaces etc. While the overall 3D Graphics will be simple and not pixelated, but the models will be low poly and the textures will be retro.

### Goals
Since this may be a project similar to live service games, that are never fully done, we need to define what our goals are.
- Account Creation & Login Process
- Access to a hightmap API and terrain generation with dynamic Shaders/Textures
- Random City Generation at the selected Terrain
- City Expansion: Build System for Rails, Roads and Buildings
- Attack Stability Test: Different types of Passengers try to flood the city ÖPNV. Available to Test yourself and as a PvP mode.
- PvP: Uses the current saved state of a random player. Player can tap where to send passengers, which try to use the ÖPNV (Train, Bus, Airplane) and Hotels, Attractions etc. Builings and Systems have a "health" which can be different depending on the system itself (Capacity, Fun-Factor and more), if the "health" of the overall City is low enough during the Test it counts as a Defeat, else it is a Victory.
- Saving Player Data: Connect to a Database using the Backend
- Backend: Handles login, build, chooses random players to attack and saves city statistics

## Setup
Needs Node.js 22.

```
npm install
cp .env.example .env
npm run dev
```

`npm run dev` starts the backend (port 3000) and the vite dev server (port 5173), the game runs on http://localhost:5173. Without SMTP settings in `.env` the mails (verification, password reset) are printed to the server console.

Other scripts:
- `npm run build` builds the frontend into `frontend/dist`, `npm start` serves it with express
- `npm run release` builds the frontend and packs everything for the server into a zip, see Deployment
- `npm test` runs the unit and api tests (vitest + supertest)
- `npm run lint` / `npm run format` for eslint and prettier

All gameplay numbers (costs, capacities, passenger types, vehicles, rewards) are in `shared/balancing.js`.

Heights come from the AWS terrain tiles, rivers and lakes are found on the OpenStreetMap tiles (water color). Both are cached in `backend/cache/`.

## Deployment with Plesk

The game runs with the Node.js extension of Plesk (Phusion Passenger), everything is done in the panel, no SSH needed.

1. `npm run release` builds the frontend and packs what the server needs into `release/oepnv-empire-<date>.zip` (backend, shared code, built frontend, language files, `package-lock.json`).
2. In the file manager of the domain: upload the zip into `httpdocs` and extract it there. Next to `httpdocs` (not inside, so it can't be downloaded) create a folder `oepnv-data` for the database and the tile cache.
3. Node.js of the domain:
   - Node.js version 22 or newer
   - Application Root `/httpdocs`, Document Root `/httpdocs/frontend/dist`
   - Application Startup File `app.cjs` (Passenger loads CommonJS, it imports the ES module server)
   - Application Mode `production`
   - Custom environment variables:
     - `APP_URL` = `https://<domain>` (for the links in the mails)
     - `DATABASE_FILE` = `../oepnv-data/empire.db`
     - `CACHE_DIR` = `../oepnv-data/cache`
     - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` for the verification and password mails (a mailbox of the domain works)
   - "NPM install", then "Restart App"
4. SSL/TLS: a Let's Encrypt certificate and the redirect from http to https. In production the login cookie is only sent over https.

The database is created with all tables on the first start. Updates: `npm run release`, upload and extract the new zip over the old files (`oepnv-data` stays untouched), "NPM install" if dependencies changed, "Restart App".

# Tasks
1. CSS Collisions: The CSS class `tab-pane` and `overlay` collide in the `position` property. The `tab-pane` class has a `position: relative;` while the `overlay` class has a `position: absolute;`. Here `position: absolute;` overrides `relative`, this is due to the declaration order inside the CSS file. The overlay class is implemented in `style.css`, while tap-pane is inside tabs.css. `tabs.css` is imported at the top of `styles.css`, therefore all its rules have a lower precedence than the rules defined later in the files itself. The solution would be to combine both classes inside a special rule and set the `position` that is required, instead of relying on the order of CSS files.

### Transparency
Generative AI will be used in this Project to discuss ideas, architecture as well as performance optimization and independent test writing. Also Inline code completion from GitHub Copilot may be used, if the suggested code snippets is equal or similar to what the Dev wanted to write. Due to Illness and little remaining time some features and content additions have been made with Claude Opus 5.5. Claude also helped to eliminate Bugs before they got committed.
