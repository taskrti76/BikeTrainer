# ERG Trainer

Phone web app (PWA) that controls a Wahoo Kickr Core (any FTMS trainer) in ERG mode, with workout builder and HR from a Garmin watch.

## Deploy (GitHub Pages, ~3 min)

1. New GitHub repo, e.g. `erg-trainer`. Upload all files from this folder to the root.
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

## Workout script

```
10m 40%-70%            # warmup ramp, % of FTP
3x(12m 90% @90; 4m 55%) # repeats, @ = cadence target (display only)
5m 200                 # absolute watts
20m 100-350            # ramp in watts
8m 55%-40%
```
Items: newline, `;` or `,`. Durations `1h`, `10m`, `45s`, `1m30s`. Repeats nest.
`.zwo` files (Zwift workouts, e.g. from whatsonzwift.com) import and convert to this format.

During a ride: ±5% intensity scales the whole workout; Skip jumps to next segment.

## Garmin

- Recommended: record on the watch. Fenix → Indoor Bike → pair Kickr as power sensor (ANT+). Watch logs HR + power + cadence, syncs to Garmin Connect, counts for training load.
- Fallback: Settings → Export TCX → Garmin Connect web → Import Data. Don't do both (duplicate ride).

## Files

- `index.html` UI · `app.js` Bluetooth + ride engine · `workout.js` script parser + .zwo import
- `sw.js` offline cache · `manifest.webmanifest` + icons: installable app
