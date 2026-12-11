# Head Unit & Bridge Hardware Specs

Facts about the hardware in [`proposed-headunit.md`](proposed-headunit.md), taken from manufacturer documents. Each fact cites its source. Anything not in a primary source is marked **UNVERIFIED**.

## Pioneer DMH-WT3800NEX (Gomtuu's head unit)

Sources:
- Operation Manual (English, ©2022, covers DMH-WT3800NEX / DMH-WT38NEX): [`reference/pioneer-dmh-wt3800nex/DMH-WT3800NEX_operation-manual_EN.pdf`](reference/pioneer-dmh-wt3800nex/DMH-WT3800NEX_operation-manual_EN.pdf), from [Pioneer's asset host](https://images.salsify.com/images/bnysyp0celkjdlqjrxel/DMHWT3800NEXUC_EN_OM.pdf). Page numbers below are the manual's printed page numbers.
- Quick Start Guide (EN/FR/ES): [`reference/pioneer-dmh-wt3800nex/DMH-WT3800NEX_quick-start-guide_EN-FR-ES.pdf`](reference/pioneer-dmh-wt3800nex/DMH-WT3800NEX_quick-start-guide_EN-FR-ES.pdf), from [Pioneer's asset host](https://images.salsify.com/images/rnne9hpwww0b6zm07ip7/DMH-WT3800NEX_EN_FR_ES_QSG.pdf).
- Product page: <https://usa.pioneer/products/dmh-wt3800nex>

The project overview and van specs list the unit as `DMH-WT3800NEX2561`. The manuals cover `DMH-WT3800NEX`. Neither document mentions the `2561` suffix.

### Display (OM p. 120)

| Item | Value |
|---|---|
| Screen | 9.0 in wide, 16:9 |
| Effective display area | 196.608 mm × 114.15 mm |
| Pixels | **1024 × 600** (× RGB) |
| Display type | TFT active matrix |
| Operating temperature | −10 °C to +60 °C (14 °F to 140 °F) |
| Touch | Touch panel, finger only (OM p. 118) |
| Custom splash/background image size | 1024 × 600 px (OM settings, "Image size") |

### USB (OM p. 121; QSG "Connecting via the USB port")

| Item | Value |
|---|---|
| USB standard | USB 1.1, USB 2.0 full speed, USB 2.0 high speed |
| **Max current supply** | **1.5 A** (5 V, so 7.5 W) |
| Storage classes | MSC, MTP |
| Hubs | Not supported (OM p. 41) |
| Port | One USB port, on the supplied 1.5 m USB cable |
| Cable length limit | Supplied cable + USB-A→USB-C cable: **4 m total**. Supplied cable + USB-A→micro-B: 2 m total. |
| Android Auto requirement | `[USB MTP]` must be **Off** to use Android Auto or WebLink (OM p. 60, 85) |
| Video decode from USB storage | H.264 Baseline/Main/High, max 1920 × 1080, max 30 fps (OM p. 121, media chart) |

### Android Auto (OM p. 60–63)

- **Wired** over USB, and **wireless natively**. The unit has its own Wi-Fi radio and runs wireless Android Auto without a dongle.
- Wireless Android Auto needs `[Select Wi-Fi]` set to `[Smartphone]`. In that mode the head unit **is the access point** and the phone joins it (OM p. 29, 61).
- `[Select Wi-Fi]` has two modes, and the unit uses one at a time:
  - `[Smartphone]`: the head unit runs its own access point for CarPlay / Android Auto / CarAVAssist.
  - `[Hotspot]`: the head unit joins an existing Wi-Fi network as a client. This is used for internet services such as weather (OM p. 27–29).
- Per Pioneer, wireless Android Auto requires "a compatible Android smartphone with an active data plan" (OM p. 60).
- An Android Auto phone is also connected over Bluetooth at the same time. Up to 5 Bluetooth devices can be registered (OM p. 62).
- Split screen (Android Auto + unit source) and auto-launch are user settings (OM p. 62–63).
- Pioneer requires the GPS antenna and the **speed signal cable** to be connected for Android Auto (OM p. 60).

### Wi-Fi (OM p. 122)

| Item | Value |
|---|---|
| Standards | 802.11 b/g/n (2.4 GHz), 802.11 a/n/ac (5 GHz) |
| Channels | 1–11 (2.4 GHz); **149, 151, 155** (5 GHz) |
| Security | Open, WPA/WPA2/WPA3 Personal |
| Output power | +16.5 dBm (2.4 GHz), +17.5 dBm (5 GHz) |

### Bluetooth (OM p. 122)

- Bluetooth 5.2, Class 2 (+4 dBm). BLE +5 dBm.
- Profiles: HFP 1.7.2, PBAP 1.2.3, A2DP 1.3.2, AVRCP 1.6.2, SPP 1.2, AVCTP 1.4, AVDTP 1.3, DIP 1.3, GAVDP 1.3, OPP 1.2.1, RFCOMM 1.2.
- Phone calls go over **HFP** (Bluetooth hands-free).

### Built-in GPS (OM p. 122)

- GNSS: GPS L1C/A, SBAS, GLONASS L1OF, Galileo E1B/C. 72 channels. Updates about once per second.
- External flat antenna on a 3.55 m cable.

### Wiring inputs relevant to GOMAC (QSG wiring diagram)

- **Parking brake sense** (light green): must connect to the power-supply side of the parking brake switch. If it's wrong or missing, "certain functions of this product will be unusable."
- **Car speed signal input**: also required for Android Auto (see above).
- **Reverse gear signal** (violet/white), **rear view camera in** (brown), **second camera in** (yellow), **rear monitor video out** (yellow), AUX in, wired remote (steering-wheel control adaptor).
- **System remote control output**: max 300 mA at 12 V DC, live at ACC ON.
- Microphone: external, 3 m cable.

### Power & audio (OM p. 119–123)

- 14.4 V DC rated (10.8–15.1 V allowed). Max current draw 10.0 A.
- 4 × 50 W max; 4 × 14 W RMS (CTA-2006). Pre-outs 2.0 V max (6 channels).

### Firmware

- Updates install from a USB storage device (OM "System firmware update").
- **Latest published firmware: 2.00** (`DMH-WT3800NEX.avh`), described as "minor bug fixes". Source: Pioneer's [System Firmware Update Instructions](https://images.salsify.com/image/upload/s--UUPTNW0d--/vypqzmx58mfdiond0djo) (©2026), plus the matching [customer notice dated 2025-08-18](https://images.salsify.com/image/upload/s--kmBgj5xd--/kqhzulwqkrloe0ls0kug.pdf). Earlier releases were 1.52 and 1.54. Downloads are at <https://usa.pioneer/pages/support>.
- Gomtuu's unit is believed to be on 2.00 (navigator, 2026-12-11). Check it on the unit under System Settings → [System Information] → [Firmware Information] (OM p. 90).

## Raspberry Pi 5, 1 GB (bridge node)

Source: Raspberry Pi white paper [RP-010033-WP, "H.264 encoding performance on Raspberry Pi 5 series computers"](https://pip-assets.raspberrypi.com/categories/685-app-notes-guides-whitepapers/documents/RP-010033-WP-1-H.264%20encoding%20performance%20on%20Raspberry%20Pi%205_series%20computers.pdf).

- **No hardware H.264 encoder.** The Pi 5 encodes H.264 in software (libx264) on its four Cortex-A76 cores.
- Raspberry Pi reports 1080p30 H.264 software encoding in real time, using about 60% of CPU.
- The Pi 5's hardware video decode is HEVC only; H.264 decode is also software.

**UNVERIFIED**: the Pi 5's power draw while bridging and encoding, compared with the head unit's 1.5 A USB supply. This needs measuring on the real hardware.

## How the specs line up with `proposed-headunit.md`

| Doc says | Spec says |
|---|---|
| Pioneer panel is 1024 × 600 | Confirmed (OM p. 120). |
| Pioneer has no HDMI input | Confirmed. Video inputs are composite cameras only (QSG). |
| USB supplies up to 1.5 A / 7.5 W | Confirmed (OM p. 121). |
| Pi 5 encodes the local stream with x264 | Confirmed as the only option. The Pi 5 has no hardware encoder (RP white paper). |
| Phone calls ride an Android Auto "Telephony" channel | The Pioneer handles calls over Bluetooth HFP (OM p. 122). Corrected in the proposal. |
| Dashboard at `http://theflea:8091` | Port 8091 listens on 127.0.0.1 only and is served at `https://theflea.tail6388a4.ts.net:8091` (dashboard README). Corrected in the proposal. |
| Bridge provides wireless Android Auto | The Pioneer also does wireless Android Auto natively, as its own access point (OM p. 61). |
| Head unit's isolated 5 GHz hotspot | Confirmed. The native wireless mode is a head-unit access point on 5 GHz channels 149/151/155 (OM p. 29, 122). |
