# Neon Strike — Browser FPS Game (Session 16)

A complete, playable first-person shooting game that runs in the browser.
Built with plain HTML, CSS and JavaScript (a 2.5D raycasting engine written
from scratch) — **no libraries, no downloads, no external assets**.
Sound effects are generated with the WebAudio API.

## Features
- Pointer-lock mouse look (click **CLICK TO PLAY** to start)
- WASD / arrow-key movement with wall collision, Shift to sprint
- Shooting with crosshair, hit-marker, muzzle flash, screen shake
- Ammo (12-round magazine), reserve ammo, **R** to reload
- Enemy drones that hunt the player and attack at close range
- Health bar, damage flash, score, kills counter
- **3 waves** (5 → 7 → 9 drones, faster and tougher each wave)
- Health (+40) and ammo (+36) pickups every wave
- Win screen after wave 3, game-over screen, play-again / restart
- Pause with **P** (or Esc), live minimap, wave banners, generated sound
- Touch buttons on mobile (move / turn / fire / reload)

## Controls
| Input | Action |
|---|---|
| W A S D | Move / strafe |
| Mouse | Look and aim |
| Left click | Shoot |
| R | Reload |
| Shift | Sprint |
| P / Esc | Pause |

## Run locally
```bash
npm start
```
Then open http://localhost:3000
(No `npm install` needed — there are zero dependencies. Node 18+.)

You can also simply open `index.html` in a browser, but using the server
above is the same way Railway will run it.

## Deploy on Railway (exact steps)
1. Put this folder in a GitHub repository (upload all files, including
   `package.json`, `server.js`, `railway.json` and `Procfile`).
2. Go to https://railway.app and sign in (GitHub sign-in is easiest).
3. Click **New Project → Deploy from GitHub repo** and choose the repo.
4. Railway detects Node.js from `package.json` and runs `npm start`.
   The server reads the port from Railway's `PORT` environment variable,
   so no settings need to be changed.
5. Wait for the deployment to show **Success / Active**.
6. Open the service → **Settings → Networking → Generate Domain**
   (if a public domain is not already shown).
7. Copy the generated link, e.g. `https://your-game.up.railway.app`,
   open it, and confirm the game loads and plays. That link is the
   **live Railway link** for the submission.

## Project structure
```
index.html   page + menus + touch controls
style.css    menu / overlay styling
game.js      raycasting engine, enemies, HUD, minimap, sound
server.js    tiny zero-dependency static server (uses PORT env)
package.json start script for Railway / local
railway.json Railway deploy config
Procfile     web process command
```
