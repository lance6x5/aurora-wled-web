# Changelog

All notable changes to Aurora. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Every change is released as its own version by `tools/autosync.py`: new features bump the minor number (0.3.0),
fixes and smaller changes the patch number (0.2.1). Edits picked up automatically wait under **Unreleased** until the next release.

## [Unreleased]

## [0.27.0] - 2026-12-14

### Added
- Sleep timer - lights dim slowly over the last few minutes, then switch off
- Light that follows the sun - cool, bright white by day and warm white in the evening, leaving alone any light you change by hand
- Vacation mode - lights go on and off at random through the evening while you're away
- Scene playlists - step through your scenes every few minutes, in order or shuffled
- Webhooks - addresses that Home Assistant, IFTTT, a doorbell or a Stream Deck can call to switch lights, recall scenes, flash a colour and put everything back, or start the sleep timer
- Holiday themes - Christmas, Halloween, Diwali, Hanukkah, Lunar New Year, Eid, Valentine's, St Patrick's, Easter, Fourth of July, Pride and Cosy winter in one tap
- Colour themes for the classic design - Aurora, Ocean, Sunset, Forest, Rose, Midnight, Daylight and High contrast (moon button > This screen)
- More console finishes for the new design - Walnut, Studio blue, Neon and High contrast

## [0.26.0] - 2026-12-14

### Added
- Sleep timer - lights dim slowly over the last few minutes, then switch off
- Light that follows the sun - cool, bright white by day and warm white in the evening, leaving alone any light you change by hand
- Vacation mode - lights go on and off at random through the evening while you're away
- Scene playlists - step through your scenes every few minutes, in order or shuffled
- Webhooks - addresses that Home Assistant, IFTTT, a doorbell or a Stream Deck can call to switch lights, recall scenes, flash a colour and put everything back, or start the sleep timer
- Holiday themes - Christmas, Halloween, Diwali, Hanukkah, Lunar New Year, Eid, Valentine's, St Patrick's, Easter, Fourth of July, Pride and Cosy winter in one tap
- Colour themes for the classic design - Aurora, Ocean, Sunset, Forest, Rose, Midnight, Daylight and High contrast (moon button > This screen)
- More console finishes for the new design - Walnut, Studio blue, Neon and High contrast

## [0.25.0] - 2026-12-11

### Added
- The original design is back as the default; the new design is one tap away under Design: New
- Design: Classic | New at the foot of the side rail on computers and landscape tablets, and under This screen (the moon button) on every screen. The switch takes effect straight away and this device remembers it
- Both designs share everything: lights, rooms, scenes, favourites and this screen's settings stay the same when you switch, in the hub and in the web edition
- Links you share or save (a room, the wall panel, the home-screen shortcuts) open in whichever design this device uses

### Changed
- The classic design keeps the new name: it is simply Aurora, with no extra credit lines
- In the classic design, the keyboard focus ring is always visible, messages at the bottom of the screen are announced to screen readers, pinch-zoom is no longer blocked, and the device's "reduce motion" setting is followed
- In the new design, This screen (the moon button) is back in the top bar on phones, and the side rail's small keys sit two by two so everything fits
- The web edition works offline in both designs

## [0.24.0] - 2026-12-11

### Added
- A new look: Aurora is now a lighting console. A matte black desk, or a grey one in light mode, with printed labels, long-throw faders on channel strips, LED keys and lit value displays
- Fader bank on the Control tab: Master, Speed, Intensity and White as tall faders side by side. Grab a fader's cap to move it, tap the slot to jump; swiping elsewhere still scrolls the page
- Gel book: the colour swatches are now named gels (Primary Red, Bastard Amber, Congo Blue, Open White and more), and the gel that matches the current colour is marked
- Scene memories: scene buttons are numbered keys with an LED that stays lit on the last scene you recalled and blinks while the lights catch up
- Blackout: the All off key is now Blackout. It stays lit after you press it, and pressing it again brings back exactly what was on (also on the wall panel)
- Keys for a live show: 1 to 9 recall the first nine scenes, B is blackout, Esc closes a dialog
- Console finish (moon button > This screen): match this device's light or dark setting, or always black, or always grey

### Changed
- The app is now simply called Aurora, with a fader logo, everywhere: the page title, the home-screen name, the wall panel, the hub's startup window and reports. The single-file build is now `dist/aurora.py`
- Fixtures show a patch number key that selects them, and a power key with its own LED
- Speed and Intensity faders stay in place for every effect; when an effect doesn't use one it is dimmed and says so, instead of disappearing
- Effects, palettes and presets in the lists show an LED: lit for what's running, blinking for what you're previewing
- The wall panel lost its moving coloured background; it follows the console finish instead
- Icons are drawn line icons throughout (tool keys, favourites stars, drag handles, close and delete keys)
- Fonts are Antonio for labels and Sarabun for text, bundled with the app (no internet needed); their licences are in THIRD-PARTY-NOTICES.md

### Fixed
- Every fader works from the keyboard (arrows, Page Up / Down, Home / End) and tells screen readers its name and value
- Fixture selection, power keys, colour swatches and icon-only buttons have spoken names
- Messages at the bottom of the screen are announced to screen readers
- Keyboard focus is always visible, and pinch-zoom is no longer blocked
- "Reduce motion" on the device is respected: no blinking LEDs or sliding messages

## [0.23.1] - 2026-11-27

### Changed
- Find devices on an empty Control tab scans this device's own networks straight away, with a way to type an address or range instead of opening the Devices tab

## [0.23.0] - 2026-11-27

### Added
- Effect browser - every effect animating in your colours, filterable by palette, 2D, sound-reactive and favourites
- Party mode - sound-reactive effects on WLED and each brand's own effects on the other lights, in one tap
- Zones - split a WLED strip into parts with draggable boundaries, each with its own colour and effect
- Colours from a photo, for the selected lights, one colour per light, or Pixel sync
- Share a room as a link or QR code that opens just that room's lights, with no setup screens
- Home-screen shortcuts (All on, All off, Wall panel) and, in the web edition, install as an app with offline start-up

## [0.22.0] - 2026-11-27

### Added
- Schedules (Manage > Schedules) - at a time, sunrise or sunset, when someone gets home or everyone has left; turn on or off, scenes, presets, wake-up fades and pixel-sync effects for every kind of light, with the next one shown on the Control tab
- Health (Manage > Health) - Wi-Fi signal over the day, drop-outs, restarts, power estimate and firmware for each light, with tips

## [0.21.0] - 2026-11-27

### Added
- Pixel sync (Manage > Sync) - one effect streamed LED by LED to WLED, pixel controllers, Twinkly, Nanoleaf panels, LIFX strips and Hue gradient lights at the same moment, with every other light following in one colour; on each light or across all of them as one long strip
- E1.31 (sACN), Art-Net and DDP pixel controllers - Falcon, FPP, ESPixelStick and the like (Devices > Other lights)

## [0.20.0] - 2026-11-27

### Added
- Twinkly, WiZ, Shelly, Pixelblaze, OpenRGB (PC RGB), Hyperion / HyperHDR and Tuya / Smart Life lights
- Other brands' own effects in the effect list - Nanoleaf scenes, Twinkly movies, WiZ scenes, Hyperion effects, Pixelblaze patterns, Magic Home patterns, Tasmota schemes, ESPHome and Home Assistant effects, Hue colour loop
- Scan network also finds Shelly lights

## [0.19.1] - 2026-11-27

### Fixed
- Scan network on a phone (web edition) only looked at 192.168.0.x and 192.168.1.x; it now finds which home network the phone is on
- The hub's scan now covers every network adapter on the hub computer

## [0.19.0] - 2026-11-27

### Added
- LIFX, Govee, Yeelight and Magic Home (Wi-Fi LED controller) lights, with Find on my network
- Philips Hue, Nanoleaf, Tasmota, ESPHome and Home Assistant in the GitHub Pages edition, plus live sync while the page is open

## [0.18.0] - 2026-11-27

### Added
- Control Philips Hue, Nanoleaf, Tasmota, ESPHome and Home Assistant lights alongside WLED (Devices > Other lights)
- Live sync groups - pick a leading light and the rest, any brand, follow it within about 2 seconds

### Fixed
- The Project home and Feedback links showed on the Devices tab instead of About

## [0.17.0] - 2026-11-27

### Added
- Feedback tab after About - report a problem, request a feature, suggest an improvement or ask a question; each becomes a GitHub issue
- A Report button on error messages that fills in what went wrong
- Project home links (Feedback tab and About) to the project page, the web edition and reported issues

### Changed
- The GitHub Pages edition files reports on the public project repo, so anyone using it can report

## [0.16.0] - 2026-11-27

### Added
- GitHub Pages edition at https://lance6x5.github.io/aurora-wled-web/ - control your lights from Chrome or Edge with no hub; setup is kept in the browser with Export / Import

## [0.15.0] - 2026-11-27

### Added
- Report a problem and Suggest an idea (About page and bottom bar); reports become GitHub issues automatically, and wait on the hub while it's offline
- Connect to GitHub with an issues-only key, or use the GitHub sign-in already on the hub computer

## [0.14.0] - 2026-11-27

### Added
- Guided setup to find, name and group your lights into rooms and save a first scene
- Badges on Manage (firmware updates available) and Devices (lights offline)
- Wi-Fi signal bars and 'update available' on the Devices list; weak Wi-Fi warning on Control

## [0.13.0] - 2026-11-27

### Added
- Night mode (scheduled or on now) dims the screen to a warm red for dark rooms
- Option to go back to the wall panel after a few untouched minutes
- Reduce motion and large text options for this screen (moon button)

### Fixed
- Switching tabs while arranging lights could leave Arrange mode stuck

## [0.12.0] - 2026-11-27

### Added
- Press and hold a light or room (Control or wall panel) for quick controls: on/off, brightness, colours and favourite effects
- Lights on the Control tab are grouped by room, each room with its own power button
- Drag to arrange lights (Arrange) and scenes (Edit); the order is shared across devices and the wall panel

## [0.11.0] - 2026-11-27

### Added
- Undo button after All on / All off, scenes, sync and other big actions puts every light back as it was
- Star effects, palettes and presets as favourites so they're listed first, shared across all your devices
- Recent colours row and a warm-to-cool white slider on the Color pane

## [0.10.1] - 2026-11-27

### Fixed
- Solid effects were previewed in the palette (e.g. rainbow) instead of their colour on Control, the wall panel and the effect preview
- Effects on the Default palette were previewed in rainbow colours instead of colour 1; white-only colours showed orange

## [0.10.0] - 2026-11-26

### Added
- Control device cards and wall room tiles show what each light is running: colour dots, effect and palette names, and a live LED strip of the effect

### Fixed
- Rainbow effects previewed as a meteor, and Wipe Random / Chase Random as twinkle

## [0.9.0] - 2026-11-26

### Added
- All on button on the wall panel, side by side with All off, each showing how many lights it will switch
- Wall panel graphics: drifting aurora background, greeting and clock, scene colour bars, room tiles that glow in the room's colour with a brightness bar

### Changed
- All on / All off are bigger, glossier and evenly spaced in the header, side rail and on phones; Wall and full screen buttons have icons

## [0.8.1] - 2026-11-26

### Changed
- All on and All off are bigger, bolder solid buttons with icons; on the side rail they are large tiles

## [0.8.0] - 2026-11-26

### Added
- Wall-panel mode (Wall button): clock, big scene and room buttons and All off; dims after a minute and the first touch only wakes it

## [0.7.1] - 2026-11-26

### Changed
- The Devices tab shows a one-line hub notice and lists your devices first; tap the notice for all addresses
- Button colors are consistent (blue main action, red only for destructive ones) and empty lists explain the next step

## [0.7.0] - 2026-11-26

### Added
- Search box and section shortcuts in Device settings, and a slim save bar that names what you changed

### Changed
- Update, Sync and Network use two columns on landscape tablets

### Fixed
- The Update tab said 'No devices' when the app opened directly on it

## [0.6.0] - 2026-11-26

### Added
- Icon side rail on landscape tablets, giving every page the full screen height

### Changed
- Navigation is now Control, Manage, Devices and About; Manage holds Sync, Settings and Update and remembers the last one

## [0.5.0] - 2026-11-26

### Added
- Scene buttons on the Control tab (tap to apply, + Save, Edit to delete); the Scenes tab is gone

### Changed
- Control tab keeps power and brightness pinned at the top and shows Color, Effects, Palettes or Presets one at a time
- Compact device rows with a color stripe, so more devices fit

## [0.4.3] - 2026-11-26

### Changed
- Company name corrected to Silverlight DevTech (est. 2007)

## [0.4.2] - 2026-11-26

### Changed
- Company renamed from Argentry to Silverling DevTech (est. 2007): LICENSE, copyright headers, metadata, footer, copyright bar, startup banner and README; the wordmark is now SILVERLING over DEVTECH · EST. 2007

## [0.4.1] - 2026-11-26

### Changed
- Company renamed from Argentum Labs to Argentry (LICENSE, copyright headers, metadata, footer, copyright bar, startup banner and README)
- Every change is now released as its own version (features bump the minor number, fixes the patch number) and tagged on GitHub; the About page shows them all

### Fixed
- Settings PIN boxes were narrow and hid what you typed; they are now full size and show the PIN

## [0.4.0] - 2026-11-26

### Added
- Settings PINs per device (Device PINs button), with the shared PIN as fallback; devices that need one are flagged.
- Device settings and the network mass update list show each device's WLED version, build, IP and LED count.

### Fixed
- The shared settings PIN box stopped syncing with the Update tab after switching Settings sub-tabs.

## [0.3.0] - 2026-11-26

### Added
- OTA updates: each locked device can have its own OTA password, with an optional shared password for the rest.

## [0.2.1] - 2026-11-26

### Changed
- The Argentum Labs copyright now sits in a bar at the bottom of every screen (About keeps its full footer).

### Fixed
- On phones the tabs were hidden; they now get their own row under the logo.

## [0.2.0] - 2026-11-26

### Added
- About page: what the app does, details of this hub, the full changelog, copyright and license.
- Effects, palettes and presets preview in an animated strip before you apply them. Mix an effect with a palette, see it, then apply both together (or switch on "Tap applies instantly").
- Every palette in the list shows its real color gradient.
- Speed and Intensity sliders use each effect's own names and hide when unused; 2D and audio effects are tagged.
- Argentum Labs branding: Argentum Labs mark and copyright footer in the app, copyright headers in source files, author and copyright metadata, and a proprietary LICENSE.
- Auto-sync: every change is committed and pushed to GitHub automatically, including your own edits (editor hooks and a 10-minute scheduled task, installed with `tools/install-autosync-task.ps1`).
- CHANGELOG.md and COMMITLOG.md, both kept up to date automatically.

### Changed
- Renamed the app to Aurora (every light, one command), with a new wordmark and new icons.
- The shareable single file got a new name (it was `dist/wled_hub.py`).

### Fixed
- Scrolling no longer changes effects, brightness, speed or intensity by accident.

## [0.1.0] - 2026-11-26

### Added
- Hub server (Python standard library only) and a touch-friendly web app that runs on old Android and iPad browsers.
- Control many WLED devices at once: power, brightness, color wheel and swatches, effects, palettes, speed and intensity.
- Presets by name across devices, groups (rooms or zones) and scenes (snapshot and restore).
- Sync: copy colors and effect or the full state between devices, copy presets and playlists, turn WLED UDP sync on or off with sync groups.
- Raw JSON commands to `/json/state` or `/json/cfg` on many devices, and mass reboot.
- Full per-device settings editor (`cfg.json`) with "also apply to selected devices".
- Mass network update: Wi-Fi name and password, extra network (WLED 0.15+), fallback hotspot, DHCP or static IP per device.
- Automatic and manual backups of device settings and presets, with one-tap restore.
- OTA firmware updates for ESP32 and ESP8266, one device at a time, with downloads from GitHub releases and build matching.
- OTA lock support: unlock with the OTA passphrase, flash, then lock again.
- Collapsible GitHub releases list with downloaded builds marked.
- Network discovery (subnet scan, optional mDNS) and add-by-IP.
- Hub addresses shown in the startup window and on the Devices tab, with warnings for Public networks and managed firewalls.
- Single-file build (`dist/wled_hub.py`) via `build.py`.
