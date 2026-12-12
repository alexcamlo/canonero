<img src="assets/icon.svg" width="64" height="64" alt="">

# Cañonero

Created in [T3 Code](https://t3.codes).

The truck is always set up for sand, with fixed sand tyres and automatic short gearing. Just steer, accelerate and brake/reverse; there are no tyre-pressure or high/low-range controls. Momentum and route choice still matter on soft sand and steep dunes.

Tyres settle according to wheel load and footprint. Asking for more drive than the sand can support digs them deeper; gentle throttle and moving out of the soft patch help recovery. Tight turns scrub momentum, and steering or changing direction alone no longer clears burial.

The [sand-physics research](docs/research/kdj95-sand-physics.md) informs the handling. Wheelspin is estimated from undelivered drive force. Tyres pack the ground as they roll and excavate it when spinning. Reversing along a packed track gives you more grip. The game keeps a bounded grid of recent tyre contacts and draws the ruts over the terrain. The base heightfield stays fixed.

## Driving

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Throttle, brake and reverse | W / S or ↑ / ↓ | Right / left trigger |
| Steer | A / D or ← / → | Left stick |
| Chase, bonnet and driver views | V | View |
| Place or stow recovery boards | B | X |
| Right the truck | F | B |
| Return to nearby firm ground | T | Pause menu |
| Trail map | M | Y |
| Photo mode | P | A |
| Pause or resume | Esc | Start |

IJKL also works. On a touchscreen, drag forward, back or sideways to drive. Tap pause for photos, recovery and sound levels. A short keypress gives light throttle. Hold the key to build power. If the wheels start digging, ease off and rock gently between forward and reverse. Stop with both rear tyres grounded to place the boards. They return to the spare when you drive clear.

## Exploring

Drive freely or pick a place on the map. The shaded area shows explored ground, the solid line shows your route and the dashed line points to your chosen destination. Pan by dragging or using the arrows. Zoom with the wheel, + / − or the on-screen buttons. Select a point to drop a pin or use **Find a place** to locate a pass, summit or landmark. The map shows a bearing to your destination, so you can choose your own line through the terrain.

Photo mode freezes the drive. Drag or use the arrow keys to orbit, zoom in or out and press Enter or the shutter to save a PNG without the controls.

On a controller, use the D-pad to navigate the pause menu and adjust sound levels. In the map and photo modes use the stick to pan or orbit and the triggers to zoom. A selects a menu item, places a pin at the map centre or takes a photo. B returns to driving. On the map, D-pad up and down cycle through destinations, left clears the pin and right centres the truck.

Your browser saves each seed separately every 12 seconds, when you pause and when you leave. The save includes the truck's position and motion, accumulated sand, recent tracks, weather, explored ground, discoveries and waypoint. **New drive** opens another seed. Reopen the previous URL on the same device to pick up that drive. Sharing a URL shares the terrain. Progress stays in local browser storage. An explicit `?time=0.25` starts at sunrise, `0.5` at noon and `0.75` at sunset.

## Sound

The engine, suspension, wind and tyre sounds are synthesized in the browser after the first interaction. Adjust their level independently of music in the pause menu.

Radio starts off. Tap **Radio** (or press R) to play, advance through the six tracks, then turn it off. **R** toggles playback; **N** skips to the next track (and turns it on). Tracks advance automatically when finished. Hiding the tab pauses the radio; tap Radio or press R to resume.

Music: [tracks and CC0 credits](public/radio/CREDITS.md).
