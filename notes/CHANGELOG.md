# Changelog

## [0.3.0](https://github.com/ScottKirvan/GOMAC/compare/v0.2.0...v0.3.0) (2026-12-21)


### Features

* **dashboard:** add direction degrees to driving airspeed readout ([37511ed](https://github.com/ScottKirvan/GOMAC/commit/37511ed105fb147ba7e2521a17c55babed2ff791))
* **dashboard:** add header hamburger menu with Docs and GitHub links ([d4440b5](https://github.com/ScottKirvan/GOMAC/commit/d4440b5dd0ce4b34e6028eba3f7797f2ff96ea19))
* **dashboard:** add localized wind sources and driving effective windspeed ([f51e85a](https://github.com/ScottKirvan/GOMAC/commit/f51e85ae9b4922d16646552c89fdd34a013290ca))
* **dashboard:** add windowed Starlink outage, drop, latency and state ([a194a2d](https://github.com/ScottKirvan/GOMAC/commit/a194a2db6ae7f37c51617e4ff17b8a64ca073f28))
* **dashboard:** align connectivity with network/# and starlink/# MQTT feeds ([e85c9f0](https://github.com/ScottKirvan/GOMAC/commit/e85c9f021eb0b3abe2aed67a62efda60bc84d9bf))
* **dashboard:** apply offline GEOID18 correction to GPS altitude ([c1fcf2e](https://github.com/ScottKirvan/GOMAC/commit/c1fcf2e73ff2472871345b37e1e005dbb825736e))
* **dashboard:** display 1m Starlink status/averages and 15m outage summary ([d82ac93](https://github.com/ScottKirvan/GOMAC/commit/d82ac93bb9c7dc34db5f9a1fd6d20d3832fdc67e))
* **dashboard:** ingest ping-monitor/wifi/ssid and redact from public snapshot ([1b4126f](https://github.com/ScottKirvan/GOMAC/commit/1b4126fe1894cbd6f25c16c14abf92ce80890787))
* **dashboard:** overlay GPS sun inclination on solar chart ([e251a3b](https://github.com/ScottKirvan/GOMAC/commit/e251a3b0ca6e4eba88bbf74f2d31b61feb64e577))
* **dashboard:** upgrade connectivity card with Pingd-style graphs, WAN/GW split, and SSID link ([142ecae](https://github.com/ScottKirvan/GOMAC/commit/142ecaeef2061c8b8c3c49f5511cef1ec18fdf06))
* **tourguide:** add @@GOMAC actionParser, TourGuideBridge, and inject loop ([8046103](https://github.com/ScottKirvan/GOMAC/commit/80461030e4053234e9b6ffc97242b15788906192))
* **tourguide:** add Auto/Dark/Light theme support for GitHubDHC ([7e4418f](https://github.com/ScottKirvan/GOMAC/commit/7e4418f67617240b43ccb6d4279fa2b3bbea756a))
* **tourguide:** add BojuBot-ported slash commands and / composer button ([e8798c7](https://github.com/ScottKirvan/GOMAC/commit/e8798c72a3e7804f1ae7cb163fda4a23d9de9134))
* **tourguide:** add copy/reload commands, BojuBot display names, epoch reset filtering, 409 usage lock, and spec update ([f68c4af](https://github.com/ScottKirvan/GOMAC/commit/f68c4aff9c48a6008cfc73ddeca35e3a3aeecdb1))
* **tourguide:** add GitHub Pages client, Disconnected state, CORS/preflight, and docs symlink ([965ffea](https://github.com/ScottKirvan/GOMAC/commit/965ffeae62951d32ac5a048afb7d2af98dbfd144))
* **tourguide:** add loopback HTTP/SSE server, offline probe, and entrypoint ([0435569](https://github.com/ScottKirvan/GOMAC/commit/0435569f4683dc57ce5adbe260be5da9719dcda9))
* **tourguide:** add MqttContextProvider for live GPS context ([16e394a](https://github.com/ScottKirvan/GOMAC/commit/16e394a9013d6d8174a2d3c0fad6721f20d9504a))
* **tourguide:** add phone-first chat web UI and Playwright E2E tests ([361b9b0](https://github.com/ScottKirvan/GOMAC/commit/361b9b05da1f173716b509cb69ce18d7da3f66c5))
* **tourguide:** add TranscriptStore and SessionCoordinator ([eff3142](https://github.com/ScottKirvan/GOMAC/commit/eff31429e0cdde9041039fbb31455f150f2542f9))
* **tourguide:** add wildcard MQTT topic cache and filtered mqtt-snapshot queries ([f56935d](https://github.com/ScottKirvan/GOMAC/commit/f56935d56088d321ba8ade1f01527f5cfd9e9202))
* **tourguide:** add WorkspaceInit, SkillLoader, and starter skills ([b4cb427](https://github.com/ScottKirvan/GOMAC/commit/b4cb4277c263add834c93a678e93500c05597186))
* **tourguide:** align SlashMenu, usage-card UI, and Layer A prefix parameterization with BojuBot ([333c1ef](https://github.com/ScottKirvan/GOMAC/commit/333c1effdfc66528af8ac058578dfba0b604739d))
* **tourguide:** enable speaking mode prompt instruction when Audio toggle is on ([2a50cb5](https://github.com/ScottKirvan/GOMAC/commit/2a50cb5e931a8e2992bf3acf2998b8522dd376b8))
* **tourguide:** match BojuBot chat panel UI with icon toolbars, popovers, and welcome screen ([439db60](https://github.com/ScottKirvan/GOMAC/commit/439db607f41dd6835af2c6961098f91e29f18641))
* **tourguide:** port agy /usage, session-reset /audit-instructions, and BojuBot /export-session format ([bec4d87](https://github.com/ScottKirvan/GOMAC/commit/bec4d8745a02808524aa556218b101a9fa2559a5))
* **tourguide:** remove skill chips, GPS display, and title; add Settings modal for theme ([a172dea](https://github.com/ScottKirvan/GOMAC/commit/a172deaa6f58bec32198a325ba8004cbffd5d057))
* **tourguide:** scaffold package, agy CLI wrapper, and agent permissions ([bef9cfb](https://github.com/ScottKirvan/GOMAC/commit/bef9cfba96b03bf69a66969d5e1b71d2fb23ebb1))
* **tourguide:** use Obsidian stylesheet variables with GitHubDHC as default theme ([c26f368](https://github.com/ScottKirvan/GOMAC/commit/c26f3689a8b68b81d2408c1e467f3af90717ea16))


### Bug Fixes

* **dashboard:** format Starlink 15m outage seconds with 1 decimal under 10s ([3d834a0](https://github.com/ScottKirvan/GOMAC/commit/3d834a015c2eb1b1ddf83dde46a9ae12fa93d2d0))
* **dashboard:** handle offline Starlink state, alert dedup, decimal Mbps, and gap shading ([02dbe19](https://github.com/ScottKirvan/GOMAC/commit/02dbe1924dd49c1e81edca39b26839e7f4eafc24))
* **dashboard:** let server shutdown finish with requests still in flight ([8e0aec4](https://github.com/ScottKirvan/GOMAC/commit/8e0aec44590dbaaa874f326a4c2a444537c12d84))
* **docs:** fix Launch Dashboard base path in dashboard.md ([7900b3d](https://github.com/ScottKirvan/GOMAC/commit/7900b3d4582d608810b95543bca77b649401d385))
* **tourguide:** apply GitHubDHC --link-color to Markdown and bridge links ([2f4352e](https://github.com/ScottKirvan/GOMAC/commit/2f4352e1e7203e8b8e31a297fef493d33f2fd3a5))
* **tourguide:** avoid pinning --vvh when visualViewport matches window and poll resize in E2E ([6763c94](https://github.com/ScottKirvan/GOMAC/commit/6763c94067a422b2a77b9ac6bc69bb7b70c0e994))
* **tourguide:** cache-bust CSS and JS assets in index.html ([9ba0160](https://github.com/ScottKirvan/GOMAC/commit/9ba0160126b4e873b70eeb8506198af109f31f4c))
* **tourguide:** fix Overpass User-Agent/fallback, retained GPS, preview log spam, and isolation script ([a41234c](https://github.com/ScottKirvan/GOMAC/commit/a41234c1d593143e78aa92324f580ea73d8af3e3))
* **tourguide:** Linux-only process, safe stream catch, deploy-time agent sync, and raw agy 1.5.18 fixtures ([859fc3f](https://github.com/ScottKirvan/GOMAC/commit/859fc3fbdff29269c72fd1d41fb732f037af9a77))
* **tourguide:** per-endpoint Overpass timeout with private.coffee fallback, wrapper -- fix, and settings.json lockdown order ([f64710c](https://github.com/ScottKirvan/GOMAC/commit/f64710c9ef0600c2c399859deaeb01751e354643))
* **tourguide:** resize layout above mobile virtual keyboard toolbar ([a5dbd3b](https://github.com/ScottKirvan/GOMAC/commit/a5dbd3b694d277d6c4434212d71d09b7c8c35637))
* **tourguide:** run background reconnect without timeout so Chrome permission prompt can resolve ([d9262b0](https://github.com/ScottKirvan/GOMAC/commit/d9262b0484a6fa27b8d48c4bb13e6329ee38ebfe))
* **tourguide:** start in Connecting state with 5s probe timeout and Disconnected guidance ([6ae108e](https://github.com/ScottKirvan/GOMAC/commit/6ae108e15b3338c5d4fe6c888af54d99f597bf64))
* **tourguide:** use a real topic prefix in the MQTT query example ([e7e8fbe](https://github.com/ScottKirvan/GOMAC/commit/e7e8fbe7628ecacbf9ccaa40604860739f7cc6bf))

## [0.2.0](https://github.com/ScottKirvan/GOMAC/compare/v0.1.0...v0.2.0) (2026-11-28)


### Features

* **dashboard:** add a WiFi link to the footer ([#98](https://github.com/ScottKirvan/GOMAC/pull/98))
* **dashboard:** add client-side location and timezone awareness ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** add full-height altitude tape to Location card ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** cache last snapshot for offline viewing ([#104](https://github.com/ScottKirvan/GOMAC/pull/104))
* **dashboard:** convert compass to floating dial, remove position card, rename to Location ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** display daylight and header time in van timezone ([#101](https://github.com/ScottKirvan/GOMAC/pull/101))
* **dashboard:** display Fahrenheit temperature alongside feels-like temp ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** enlarge weather compass and position beside temp and wind ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** hyperlink location to maps and add heading compass to weather card ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** make the frontend an installable PWA ([#92](https://github.com/ScottKirvan/GOMAC/pull/92))
* **dashboard:** move location above temp and display sun azimuth and inclination ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))


### Bug Fixes

* add a 7-day cooldown to Dependabot version updates ([#74](https://github.com/ScottKirvan/GOMAC/pull/74))
* add Dependabot config for monthly grouped dependency updates ([#74](https://github.com/ScottKirvan/GOMAC/pull/74))
* **dashboard:** add a real maskable PWA icon ([#96](https://github.com/ScottKirvan/GOMAC/pull/96))
* **dashboard:** crop the large PWA icons tighter, less white border ([#94](https://github.com/ScottKirvan/GOMAC/pull/94))
* **dashboard:** declare currentLocation and update asset stamps ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** guard against undefined locationInfo when building maps link ([#103](https://github.com/ScottKirvan/GOMAC/pull/103))
* **dashboard:** normalize newlines when computing asset stamps ([#100](https://github.com/ScottKirvan/GOMAC/pull/100))
* **dashboard:** revert backend timezone changes ([#102](https://github.com/ScottKirvan/GOMAC/pull/102))
* tighten maskable icon safe-zone fill ([#97](https://github.com/ScottKirvan/GOMAC/pull/97))

## [0.1.0](https://github.com/ScottKirvan/GOMAC/compare/v0.0.0...v0.1.0) (2026-11-01)


### Features

* add real-time telemetry dashboard for Gomtuu ([#40](https://github.com/ScottKirvan/GOMAC/pull/40))
* auto-detect tailnet reachability instead of a separate private URL ([#44](https://github.com/ScottKirvan/GOMAC/pull/44))
* **dashboard:** add bidirectional amp gauge, Cockpit link, clarify recent peak ([#50](https://github.com/ScottKirvan/GOMAC/pull/50))
* **dashboard:** add wind, condition icons, and a 4-day forecast to weather ([d813a08](https://github.com/ScottKirvan/GOMAC/commit/d813a0817698d74cce4563929548db1d0fe25cd2)), closes [#60](https://github.com/ScottKirvan/GOMAC/issues/60)
* **dashboard:** chart solar input and energy banked across the day ([f8e48fc](https://github.com/ScottKirvan/GOMAC/commit/f8e48fc8b3f4e720ee352fa8bb3d4ce18513dc8e))
* **dashboard:** color-code Victron charge states ([c5c7836](https://github.com/ScottKirvan/GOMAC/commit/c5c78368ddd8434c658907cdf6604351d241581b)), closes [#59](https://github.com/ScottKirvan/GOMAC/issues/59)
* **dashboard:** draw the Power Gauge rings as color gradients ([a55c860](https://github.com/ScottKirvan/GOMAC/commit/a55c860220e281e12dfa98edb6139a4e90f34549)), closes [#57](https://github.com/ScottKirvan/GOMAC/issues/57)
* **dashboard:** keep and save 48h of power history with energy charged ([15c76c1](https://github.com/ScottKirvan/GOMAC/commit/15c76c1d438011dc0084f55a6719a83f84afe52a))
* **dashboard:** link Position coordinates to Google Maps ([3c8e292](https://github.com/ScottKirvan/GOMAC/commit/3c8e292fa62afb9c941035e7b1249390086bb8a3)), closes [#61](https://github.com/ScottKirvan/GOMAC/issues/61)
* **dashboard:** scale solar visuals to the all-time peak instead of a rolling window ([#50](https://github.com/ScottKirvan/GOMAC/pull/50))
* **dashboard:** server-side rolling solar peak over a configurable window (default 24h) ([#50](https://github.com/ScottKirvan/GOMAC/pull/50))
* **dashboard:** show battery current in the Power Gauge stats ([f393f6e](https://github.com/ScottKirvan/GOMAC/commit/f393f6e9789639670201fdd59bdfc7cd2685f355)), closes [#58](https://github.com/ScottKirvan/GOMAC/issues/58)
* **dashboard:** show each ring's watts in the Charge and Draw gauges ([ef28c3c](https://github.com/ScottKirvan/GOMAC/commit/ef28c3c99fcd2184fd8eedb1eb37bae734b172c5))
* **dashboard:** show live readings from the stream with smooth easing ([b60a6d7](https://github.com/ScottKirvan/GOMAC/commit/b60a6d74462e9f8d68faaa8010ea59f638f240b0)), closes [#64](https://github.com/ScottKirvan/GOMAC/issues/64)
* **dashboard:** show the Battery gauge in watts and watt-hours ([9213204](https://github.com/ScottKirvan/GOMAC/commit/92132045334de4ddadeda8e766561ff713d4fb86))
* **dashboard:** show Victron device availability and count energy by time ([0a5775a](https://github.com/ScottKirvan/GOMAC/commit/0a5775a1d59ae1a3611a29795ebde1d536a8fd02))
* **dashboard:** show Victron devices as VictronConnect-style cards ([5cec5df](https://github.com/ScottKirvan/GOMAC/commit/5cec5dfab1c28b336c6dcaed762bcc201d1b52fa))
* **dashboard:** show Victron devices by their BLE names ([41decc7](https://github.com/ScottKirvan/GOMAC/commit/41decc7d45430bf3908b007b29b317747886e53e)), closes [#55](https://github.com/ScottKirvan/GOMAC/issues/55)
* **dashboard:** split the Power Gauge into Current, Charge and Draw gauges ([bf04da7](https://github.com/ScottKirvan/GOMAC/commit/bf04da7269c47d8bc93c143c40fc848763ebc8c6))
* **dashboard:** stream fast-changing readings over Server-Sent Events ([fd74d16](https://github.com/ScottKirvan/GOMAC/commit/fd74d16f4de44c80efc741395b52a3b70b7a2026)), closes [#64](https://github.com/ScottKirvan/GOMAC/issues/64)
* **dashboard:** update the header clock from live events ([3856261](https://github.com/ScottKirvan/GOMAC/commit/38562612cb3bfb8310734127b786fa7115d5b8ec))
* publish the dashboard frontend through GitHub Pages ([#40](https://github.com/ScottKirvan/GOMAC/pull/40))
* wire position and connectivity into the dashboard ([#40](https://github.com/ScottKirvan/GOMAC/pull/40))
* wire weather into the dashboard via Open-Meteo ([#40](https://github.com/ScottKirvan/GOMAC/pull/40))


### Bug Fixes

* add VitePress local search provider to docs ([#53](https://github.com/ScottKirvan/GOMAC/pull/53))
* bind dashboard to loopback and isolate position to a tailnet-only port ([#41](https://github.com/ScottKirvan/GOMAC/pull/41))
* **dashboard:** bucket power samples into 10s so the 1-hour peak window actually spans an hour ([#50](https://github.com/ScottKirvan/GOMAC/pull/50))
* **dashboard:** fetch weather soon after startup and back off on failures ([8b2f5d9](https://github.com/ScottKirvan/GOMAC/commit/8b2f5d9acbc2d721781d74d2b26839d491b6625d)), closes [#66](https://github.com/ScottKirvan/GOMAC/issues/66)
* **dashboard:** give each instance its own MQTT client ID ([676eb86](https://github.com/ScottKirvan/GOMAC/commit/676eb86f1cbe76b248be5ee1fab135129a785e60)), closes [#54](https://github.com/ScottKirvan/GOMAC/issues/54)
* **dashboard:** increase contrast in the Power Gauge ring gradients ([74b9c76](https://github.com/ScottKirvan/GOMAC/commit/74b9c764e18813da4b9960e0a4b496ecc0320441))
* **dashboard:** keep power chart end labels inside the chart ([d65dce4](https://github.com/ScottKirvan/GOMAC/commit/d65dce42720f08c5f51b73c75a163e911c6e23c6)), closes [#56](https://github.com/ScottKirvan/GOMAC/issues/56)
* **dashboard:** load each frontend file by content hash so deploys show on reload ([c7ca4a7](https://github.com/ScottKirvan/GOMAC/commit/c7ca4a7e1924a1338e8e3d9941d6dad670ed441f))
* **dashboard:** make recent-peak a real 1-hour window, not sample count ([#50](https://github.com/ScottKirvan/GOMAC/pull/50))
* **dashboard:** make the Victron device cards compact like VictronConnect ([47fa46f](https://github.com/ScottKirvan/GOMAC/commit/47fa46faa6ae657e30dcf1423154db05a916e5ed))
* **dashboard:** run ring gradients along the visible arc and widen them ([c3e0259](https://github.com/ScottKirvan/GOMAC/commit/c3e02592bd5c7cb7dd02f422216f7086af459f6f))
* **dashboard:** switch to the tailnet backend once the browser allows it ([fa2d98b](https://github.com/ScottKirvan/GOMAC/commit/fa2d98b4cd319e86dede4c394e672ae66ecfa4a8))
* point public dashboard at Funnel's actual supported port ([#43](https://github.com/ScottKirvan/GOMAC/pull/43))
* replace WebSocket push with plain JSON polling ([#40](https://github.com/ScottKirvan/GOMAC/pull/40))

## 0.0.0 (2026-09-01)


### Features

* add a real HA volume slider alongside the existing nudge buttons ([4e069b6](https://github.com/ScottKirvan/GOMAC/commit/4e069b650b1ca1543200dbc9ae3c823bb513f238))
* add custom Lovelace card for the pianobar media_player entity ([954ce73](https://github.com/ScottKirvan/GOMAC/commit/954ce733bb3c8b7bba308cf723bd6bc16cdf03ae))
* add Home Assistant media_player integration for pianobar ([25e960d](https://github.com/ScottKirvan/GOMAC/commit/25e960dbc683ae29438bbf70439bf2fadcb9e7b6))
* add Phase 1 pianobar bridge daemon ([6eed3f7](https://github.com/ScottKirvan/GOMAC/commit/6eed3f7558cc7a9c16b0afea0c0d2059db36b946))
* add Phase 2 pianobar telemetry and station selection ([8f2846c](https://github.com/ScottKirvan/GOMAC/commit/8f2846c37aaba1ce97801581a934e6fb659b9b0f))
* add systemd deployment for the pianobar daemon ([2b8e619](https://github.com/ScottKirvan/GOMAC/commit/2b8e6193e52bc246a18a40ba1bfbc7c7c0df3a5f))
* add wpctl-based system volume control ([77ba5f4](https://github.com/ScottKirvan/GOMAC/commit/77ba5f40e4b29d3cc4c7d9d1363250a2d6de4830))
* publish Home Assistant MQTT discovery for pianobar daemon ([566d752](https://github.com/ScottKirvan/GOMAC/commit/566d752cb55d702eab5f4eb08cef92215254147d))
* real media_player HA integration for pianobar ([873cd82](https://github.com/ScottKirvan/GOMAC/commit/873cd823c0a0cd64529d973739ae1ceaf74167d1))


### Bug Fixes

* add changelog link to release and staging footers ([b348010](https://github.com/ScottKirvan/GOMAC/commit/b3480100dec97043b0879bfed0b574f097c300c6))
* apply a cubic curve to volume so the slider tracks perceived loudness ([2180705](https://github.com/ScottKirvan/GOMAC/commit/2180705d4885c39d1a70dbf2690467da50aa59de))
* configure autostart_station so restart actually resumes playback ([cf76130](https://github.com/ScottKirvan/GOMAC/commit/cf761302e2c23774b031396f40841b52d0b6298f))
* drop redundant 'All rights reserved' from credits ([07b7caf](https://github.com/ScottKirvan/GOMAC/commit/07b7caf014b167440640aea672411736f2c61bd4))
* ensure pianobar's control fifo exists and guard against pidfile pid reuse ([8976830](https://github.com/ScottKirvan/GOMAC/commit/8976830f02b18fd1ff849653fb40bc6e6d48f051))
* fill in project_context, tagline, and footer for GOMAC ([1396d49](https://github.com/ScottKirvan/GOMAC/commit/1396d49f12c62ecaba978813f071d2fb06323859))
* prevent systemd from killing pianobar on daemon restart ([7c9cc82](https://github.com/ScottKirvan/GOMAC/commit/7c9cc82e9d700eec425452acfba93723a601356b))
* quote TODO placeholder values in docs/index.md frontmatter ([f5fc9cf](https://github.com/ScottKirvan/GOMAC/commit/f5fc9cf2e3bd3d5f23ea3906da38afb8c51a8fba))
* rename logo asset to logo.png and update README reference ([ba7fd49](https://github.com/ScottKirvan/GOMAC/commit/ba7fd49d79cdfea9a53acf37b37bf47db6d2d89d))


### Reverts

* remove the added volume curve, wpctl already applies one ([28993ab](https://github.com/ScottKirvan/GOMAC/commit/28993ab4e566580d918e919323b8640fb73e2686))

## Changelog
>[!NOTE]
> This file and it's version format is automatically 
> generated by [Please-Release](https://github.com/googleapis/release-please-action), 
> and adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
