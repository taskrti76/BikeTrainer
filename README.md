# ERG Trainer

Phone web app (PWA) that controls a Wahoo Kickr Core (any FTMS trainer) in ERG mode, with workout builder and HR from a Garmin watch.

## Deploy (GitHub Pages, ~3 min)

1. New GitHub repo, e.g. `erg-trainer`. Upload all files from this folder to the root, **including the `vendor/` folder** (3D engine).
2. Repo → Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)` → Save.
3. After ~1 min open `https://<username>.github.io/erg-trainer/` in **Chrome** on the phone.
4. Chrome menu ⋮ → *Add to Home screen* / *Install app*. It now runs as a standalone app.

Web Bluetooth needs HTTPS (Pages gives it) and Chrome on Android. It does not work on iPhone Safari.

After changing files: bump `VERSION` in `sw.js` so the phone picks up the update.

## Use

1. Close Zwift / Wahoo app (only one app may control the trainer).
2. Pedal to wake the Kickr → tap **Trainer** chip → pick it.
3. Fenix: hold UP → Watch Sensors → Wrist Heart Rate → Broadcast Heart Rate → tap **HR** chip.
4. Workouts → **Ride** on a workout (or **Free ride** for manual watts) → **Start**.

Screen stays on during a ride (wake lock). Keep the app in the foreground.

## Workout builder

Workouts → **+ New** (or **Edit**). Garmin-style blocks:
- **Step**: type (Warm-up / Work / Recovery / Cool-down), duration, Steady or Ramp, Watts or % FTP, optional cadence target.
- **Repeat**: N× a group of steps; repeats can hold other repeats.
- ↑ ↓ move, ⧉ duplicate, ✕ delete. Chart + duration / avg W / kJ update live.

`.zwo` files (Zwift workouts, e.g. from whatsonzwift.com) import as blocks. Old text workouts convert automatically.

During a ride: ±5% intensity (screen or Zwift Click) scales the whole workout; Skip jumps to next step.

## ERG vs Gears

Switch at the top of the Ride screen (or key `G`).
- **ERG**: trainer holds the target watts; cadence doesn't change power. Soft start applies.
- **Gears**: 24 virtual gears. Resistance = road model (cadence × gear → speed → watts for rolling + air + gradient, using your weight).
  Click / `← →` shift, `↑ ↓` or ▼▲ buttons change gradient (−10…+20%). Works before Start too. A loaded workout's target is shown as a guide only.
- Virtual speed and distance are recorded (also in TCX).
- Settings → Virtual gears: number of gears, lowest / highest ratio (chainring ÷ cog), wheel circumference. Shows the full gear table with speed at 90 rpm.
- **Clear** on the chart wipes the graph (only when not recording).

## PC

Same URL in Chrome or Edge (Windows 10/11, needs Bluetooth). Wide layout: tiles in one row, big chart, workout list + editor side by side.
Keys on the Ride tab: `Space` start/pause · `←` `→` −/+ 5% (or 5 W in free ride) · `↑` `↓` ±10 W / ±5% · `S` skip.
Workouts and settings are stored per device. Only one device (phone or PC) should control the trainer at a time.

## Rider & stats

Settings → Rider: FTP and weight. W/kg shows on target, live power (3 s average), FTP and last ride.
Last ride shows avg power / HR / W/kg, kJ, best 1 / 5 / 20 min and an FTP estimate (95% of best 20 min).

## Watch pairing

Fenix: Indoor Bike → Sensors → Add New → pick **ID + lightning bolt** (ANT+ power). Not the trainer icon (watch would try to control resistance), not the Bluetooth "KICKR CORE" entry (Bluetooth busy with the app).

## Garmin

- Recommended: record on the watch. Fenix → Indoor Bike → pair Kickr as power sensor (ANT+). Watch logs HR + power + cadence, syncs to Garmin Connect, counts for training load.
- Fallback: Settings → Export TCX → Garmin Connect web → Import Data. Don't do both (duplicate ride).

## World (3D routes)

- **World** tab: 24 routes on 15 terrains, plus a random route generator (terrain, profile, length, seed, tunnels, switchbacks, gravel).
- **Import GPX**: ride a real route's distance and elevation (Garmin Connect / Strava / Komoot course export). Scenery uses the terrain picked in Random route (Any = picked by altitude).
- Routes have villages (houses, church, street lamps, side road), river bridges, gorge viaducts, lakes, wind farms, lighthouses, boats, cows/sheep, km posts, signs (5 km, km to go, 1 km flag, summit banners) and spectators on climbs and at the finish.
- **Time of day**: Auto (clock), Morning, Midday, Sunset, Night (lit windows, street lamps, bike headlight, stars). **Weather**: Auto, Clear, Cloudy, Fog, Rain, Snow.
- **Ghosts 0-5** at a set % of FTP. *Adapt to me*: 0% fixed tempo, 50% they wait ~15–25 m ahead / push to catch you, 100% they stay in draft range (and stop if you stop). **Drafting** cuts air drag up to about −33% right on a wheel.
- **Map**: shaded terrain, forests, water, contour lines, route coloured by gradient, km markers, villages. Tap the ride map to zoom (700 m / 1.8 km / whole route).
- **Graphics**: High = shadows + longest view; Medium is the phone default. *Keep it smooth* lowers resolution, then shadows, grass, distant trees, view distance to stay above ~30 fps, and raises them again when there is headroom. Rendering is capped at 60 fps. *Show FPS* shows the live frame rate.
- **Gears in World**: resistance = road force at your current speed (gradient averaged over a bike length, drafting, air drag) × your pedalling speed in the gear. Momentum carries you over short rises; pedalling slower than you roll (fast descents) is light; hints suggest shifting when the gear is far too heavy or light.
- Keys: Space start/pause, ←/→ shift, V camera, Esc exit.


## iPad / iPhone

Safari and every other iOS browser have no Web Bluetooth. Install the free **Bluefy – Web BLE Browser** from the App Store and open the app's address in it. The 3D world works in Bluefy too. Can't install to the Home Screen from Bluefy: open it in Bluefy each time.

## Display

Settings → Display: **Units** (km · km/h or mi · mph, also feet for climbing, map scale, signs in World) and **Text size** (S / M / L / XL, scales the whole app and both ride screens).

## Workouts in World

World → Ride mode → **Workout**, pick a workout. ERG holds the workout watts (soft start works); climbs change your speed in the world, not the resistance. +/− (Click, ← →, on-screen) change intensity. HUD shows target, step, time left and the workout graph. *Ghosts ride % of your target* makes ghosts follow the workout. When the workout ends you keep riding in gears; the ride ends at the finish line.

## Graphics presets

Low / Medium / High / **Ultra (PC)**: Ultra adds glow (bloom), soft long shadows, ~8 km view, denser grass and forests. All presets: filmic colours, smooth terrain with rock texture on steep slopes, sky with sun glow.

## Zwift Ride handlebars

Settings → Zwift Click / Zwift Ride → **Connect Zwift Ride handlebars** (wake both hoods first, close Zwift / Companion / ROUVY). Only the left controller connects; it reports both hoods.
- Shifting: *Left easier · right harder* (like Zwift) or *Each side up/down*; 1–3 gears per press; hold to keep shifting; brake levers and D-pad ▲/▼ can shift too.
- A = start/pause, Y = camera view (World), Z = skip workout step. In workouts shifting changes intensity ±5%.
- Zwift Ride V2 (firmware 1.3+) hides its button service until unlocked by Zwift or ROUVY; pair it there once if connecting fails.
- Protocol as decoded by the open-source BikeControl app (GPL-3.0); untested on real hardware.

## Files

- `index.html` UI · `app.js` Bluetooth + ride engine · `workout.js` script parser + .zwo import
- `routes.js` routes, terrain, rivers/lakes/villages, GPX · `world.js` 3D renderer, riders, ghosts, drafting, weather · `props.js` 3D models · `map.js` + `mapworker.js` map · `vendor/three.module.min.js` three.js r170 + `vendor/post/` bloom (MIT)
- `sw.js` offline cache · `manifest.webmanifest` + icons: installable app
