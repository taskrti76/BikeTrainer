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

- **World** tab: 24 routes on 15 terrains (spruce/leaf/autumn forest, desert, red canyon, alpine pass with switchbacks, tunnels, sea cliffs, gravel, farmland, winter, volcanic, tropical lagoon, savanna, Mediterranean, lakeside). Filter by terrain.
- **Random route**: pick terrain, profile (flat/rolling/hilly/climb), length, seed (same seed = same route), tunnels, switchbacks, gravel.
- **Ghosts 0–5**: each rides a set % of your FTP. *Adapt to me* = how much they ease off when you drop back and push when you pass, so the group stays together.
- **Drafting**: riding close behind someone cuts your air drag (up to about −33% right on a wheel, fading to 0 at ~12 m). Ghosts draft too.
- Resistance comes from gradient × *Gradient feel* % + your virtual gear + drafting. Click/←→ shift, Space start/pause, V camera, Esc exit.
- *Preview without trainer*: ride the world at set watts, to look around.
- Quality: Medium is default on phone; use Low if it stutters.

## Files

- `index.html` UI · `app.js` Bluetooth + ride engine · `workout.js` script parser + .zwo import
- `routes.js` route + terrain generator · `world.js` 3D renderer, rider, ghosts, drafting · `vendor/three.module.min.js` three.js r170 (MIT)
- `sw.js` offline cache · `manifest.webmanifest` + icons: installable app
