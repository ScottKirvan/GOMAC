# Changelog

## [0.2.0](https://github.com/ScottKirvan/GOMAC/compare/v0.1.0...v0.2.0) (2026-11-28)


### Features

* **dashboard:** add a WiFi link to the footer ([07fa1fd](https://github.com/ScottKirvan/GOMAC/commit/07fa1fd1b771d42cc0e345baae7e91590ff509a6))
* **dashboard:** add client-side location and timezone awareness ([bf8a165](https://github.com/ScottKirvan/GOMAC/commit/bf8a16598ada34359b05463f0be8fd0da7f4e0a6))
* **dashboard:** add full-height altitude tape to Location card ([d81dd76](https://github.com/ScottKirvan/GOMAC/commit/d81dd7630b9a7af7de875f2e08a26046f532dcc0))
* **dashboard:** cache last snapshot for offline viewing ([1c10128](https://github.com/ScottKirvan/GOMAC/commit/1c10128b8d9555c9d8af6563d0c17f2b32be5f1d))
* **dashboard:** convert compass to floating dial, remove position card, rename to Location ([d562935](https://github.com/ScottKirvan/GOMAC/commit/d5629355ec270a6f7f08d8918ace27707ec9e527))
* **dashboard:** display daylight and header time in van timezone ([94b240d](https://github.com/ScottKirvan/GOMAC/commit/94b240d380add5a921e7bcd562ee642854d97eca))
* **dashboard:** display Fahrenheit temperature alongside feels-like temp ([45b8bf2](https://github.com/ScottKirvan/GOMAC/commit/45b8bf240aa1ddd8215128ae7c5e9dbd958e596b))
* **dashboard:** enlarge weather compass and position beside temp and wind ([17d3853](https://github.com/ScottKirvan/GOMAC/commit/17d38538cb95c90a32f1607fde43e92c3800b5cb))
* **dashboard:** hyperlink location to maps and add heading compass to weather card ([4e2e55e](https://github.com/ScottKirvan/GOMAC/commit/4e2e55e8445839abf0d7cc011d542a9a619ef375))
* **dashboard:** make the frontend an installable PWA ([c417957](https://github.com/ScottKirvan/GOMAC/commit/c41795724430fa23ed11969aeb21d3a65c6efbd1))
* **dashboard:** move location above temp and display sun azimuth and inclination ([b7f8456](https://github.com/ScottKirvan/GOMAC/commit/b7f8456f9ece7f8b96eb1a4569d6835e1dadf40d))


### Bug Fixes

* add a 7-day cooldown to Dependabot version updates ([35fae1a](https://github.com/ScottKirvan/GOMAC/commit/35fae1ac99e36a6da83c5713f9327a5e44851fd7))
* add Dependabot config for monthly grouped dependency updates ([8fecfc3](https://github.com/ScottKirvan/GOMAC/commit/8fecfc3654d3aace07cf07f10d6d91a084dbac99))
* **dashboard:** add a real maskable PWA icon ([2618a67](https://github.com/ScottKirvan/GOMAC/commit/2618a671afe05c6dcef9a657b38f188a275ea4a3))
* **dashboard:** crop the large PWA icons tighter, less white border ([b38369b](https://github.com/ScottKirvan/GOMAC/commit/b38369bb262318b9d4dd598eba199a30a44b31b7))
* **dashboard:** declare currentLocation and update asset stamps ([0a6dbbf](https://github.com/ScottKirvan/GOMAC/commit/0a6dbbfcbff916fb45dd57119f7834d5910a42ef))
* **dashboard:** guard against undefined locationInfo when building maps link ([e2f08fd](https://github.com/ScottKirvan/GOMAC/commit/e2f08fd910df8d8e2b94853bf8cf4c4ded870752))
* **dashboard:** normalize newlines when computing asset stamps ([a7423c8](https://github.com/ScottKirvan/GOMAC/commit/a7423c844603f9d97ae26a226442503940645549))
* **dashboard:** revert backend timezone changes ([e4e95c0](https://github.com/ScottKirvan/GOMAC/commit/e4e95c03b2da028248de99b9b2e6fd3c84a45ac9))
* tighten maskable icon safe-zone fill ([8b5906d](https://github.com/ScottKirvan/GOMAC/commit/8b5906dadd8c7b9926e28723b21e5d376b8b0ee0))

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
