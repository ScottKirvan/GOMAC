# Head Unit First Test: Pi 5 Bridge Build Steps

Step-by-step setup for the first head unit test decided in
[`proposed-headunit.md`](proposed-headunit.md): run `aa-proxy-rs`
unmodified on the 1GB Pi 5 and find out whether it works with the Pioneer.

The test answers three questions:

1. Does the Pioneer accept the Pi 5 over USB as an Android Auto device?
2. Does wireless Android Auto from the phone run through it?
3. How much current does the Pi draw from the Pioneer's USB port (rated 1.5 A max)?

Sources: the `aa-proxy-rs` README and release notes
(<https://github.com/aa-proxy/aa-proxy-rs>), the `aa-proxy` docs
(<https://github.com/aa-proxy/docs>: Getting Started, Supported Hardware,
Troubleshooting), and the Pioneer manuals in
`reference/pioneer-dmh-wt3800nex/` (see [`headunit-specs.md`](headunit-specs.md)).
Anything those sources don't state is marked **UNVERIFIED**.

## What you need

- The 1GB Raspberry Pi 5.
- A microSD card. The aa-proxy docs say many odd failures (freezes, partial
  boots) come from a bad card, so keep a spare.
- A **data-capable** USB-A to USB-C cable, to connect the Pioneer's USB
  cable to the Pi. Pioneer's limit: its own 1.5 m USB cable plus a USB-A to
  USB-C cable may total **4 m at most** (Quick Start Guide).
- A USB-A inline current meter (a USB power tester that passes data
  through), to measure the Pi's draw. It goes between the Pioneer's USB
  cable and the Pi's cable.
- A computer to flash the card. A laptop with Wi-Fi also helps for reaching
  the Pi's web page while your phone is busy running Android Auto.
- Your phone (Android Auto capable).

## 1. Check Android Auto works on the Pioneer without the Pi

The aa-proxy docs make this the first step: it proves the head unit side
works before the Pi is added.

1. On the Pioneer, check that **`[USB MTP]` is Off** (Settings; OM p. 85).
   Android Auto doesn't work with it on.
2. Plug your phone into the Pioneer's USB cable and confirm Android Auto
   starts on the dash (OM p. 61).
3. Unplug the phone.

## 2. Keep the Pioneer's own wireless Android Auto out of the way

The Pioneer can run wireless Android Auto by itself, but only when
`[Select Wi-Fi]` is set to `[Smartphone]` (OM p. 29, 61). For this test the
phone should connect through the Pi, not straight to the Pioneer.

- Set **`[Select Wi-Fi]` to `[Hotspot]`** (OM p. 27–28, 101). You don't
  need to join a network.

UNVERIFIED: whether the Pioneer would otherwise try to start its own
wireless session with a phone that's paired to it. Setting `[Hotspot]`
removes the question, per the manual's statement that wireless Android
Auto needs `[Smartphone]`.

## 3. Flash the SD card

1. Download **`rpi5-sdcard.img.xz`** from the latest `aa-proxy-rs` release
   (v1.3.0, 2026-11-26): <https://github.com/aa-proxy/aa-proxy-rs/releases>.
2. Flash it with Raspberry Pi Imager ("Use custom" image), balenaEtcher or
   Rufus. Don't flash through a USB hub; connect the card reader directly.
   If the Pi won't boot later, reflash or try another card before anything
   else (aa-proxy Troubleshooting).
3. Insert the card fully, contacts facing the board.

UNVERIFIED: the aa-proxy hardware page lists the Pi 5 with 2–16 GB of RAM;
it doesn't mention the 1 GB model.

## 4. Bench check (before the van)

This confirms the Pi boots and the software starts, without the Pioneer.

1. Power the Pi from a normal USB-C supply.
2. Once it has booted you should see a Wi-Fi network **`aa-proxy`** and a
   Bluetooth device **`aa-proxy-*`**. If neither appears, the docs point
   to power, the SD card, or the image.
3. Join `aa-proxy` from the laptop (password `aa-proxy`) and open
   <http://10.0.0.1>. That's the aa-proxy web page, where every setting in
   `/etc/aa-proxy-rs/config.toml` can be changed and logs downloaded.
4. **Change the defaults** there: the Wi-Fi password, and the SSH login
   (`root` / `password`), or turn SSH off. The aa-proxy docs strongly
   recommend this.
5. Optional, for driving tests: set `logfile = /data/aa-proxy-rs.log` so
   logs survive power-off (aa-proxy Troubleshooting). Otherwise logs live
   only until the Pi loses power.

## 5. Connect the Pi to the Pioneer

1. Van off. Connect: Pioneer USB cable → inline current meter → USB-A to
   USB-C cable → the Pi's **USB-C port** (the one normally used for power).
   The Pi gets both power and data from that one cable.
2. Turn the van to accessory/on so the Pioneer powers up. The Pi boots
   with it.

The aa-proxy docs name the USB-C power port as the data port for the Pi 4.
For the Pi 5 they don't say which port, but their Pi 5 logs show the USB
device controller (`dwc2`) the image uses, and that controller sits on the
USB-C port. UNVERIFIED in the docs' own words for the Pi 5.

## 6. Pair the phone and start Android Auto

1. Optional: pair the phone with the Pioneer over Bluetooth first. The
   aa-proxy docs suggest this so the phone has the right hands-free profile.
   Calls aren't part of this design, so skip it unless Android Auto won't
   start without it.
2. On the phone, open Bluetooth settings and pair with **`aa-proxy-*`**.
3. The phone should join the Pi's Wi-Fi by itself, and Android Auto should
   start on the dash. After the first time, it should reconnect by itself.

While Android Auto runs, the phone can't reach the Pi's web page. Use the
laptop on the `aa-proxy` Wi-Fi for that (aa-proxy Getting Started).

## 7. Measure power

Read the inline meter and note:

- Current while the Pi boots.
- Current at idle, waiting for the phone.
- Current with Android Auto running: Maps navigating, and music playing.
- Any reboot, freeze or dropout, and what was happening at the time.

Anything near or above **1.5 A** is over the Pioneer's rating.

## 8. Record the results

For each of the three questions at the top: yes/no, plus the numbers from
step 7. Download the log from the web page (or `/data/aa-proxy-rs.log` if
persistent logging is on) and keep it with the results.

## If it doesn't work

From the aa-proxy docs:

- **Nothing shows up on the dash, or the connection keeps restarting.**
  aa-proxy retries on purpose. Constant restarts usually mean the head unit
  isn't answering in time. Try enabling `legacy` mode in the web page's
  advanced options. If the Pioneer asks a question before starting Android
  Auto, also raise `usb_gadget_accessory_start_wait_secs` (README,
  "Head units that ask the driver first").
- **USB never works on the Pi 5.** Known Pi 5 problem: `dmesg` shows
  `dwc2 ... HANG! Soft Reset timeout` and `probe with driver dwc2 failed
  with error -16`. The fix is updating the Pi 5's bootloader: flash
  Raspberry Pi OS to a spare card, run `sudo apt update && sudo apt
  full-upgrade`, reboot, then `sudo raspi-config` → Advanced Options →
  Bootloader Version → Latest, reboot, and put the aa-proxy card back in
  (Supported Hardware, Raspberry Pi 5).
- **Bluetooth pairing is flaky.** Set `connect =` (empty) to force manual
  pairing, or reset: forget `aa-proxy` on the phone, forget the car in
  Android Auto settings, then on the Pi run
  `rm -rf /var/lib/bluetooth && sync && reboot` (Troubleshooting).
- **Android Auto stuck on the phone.** Turn off Wi-Fi and Bluetooth, clear
  Android Auto's notifications, turn Bluetooth back on (Troubleshooting).
