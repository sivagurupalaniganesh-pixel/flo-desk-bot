# Flo's body, version 1

![Flo](renders/hero.png)

A matte bent tube with a round black face, sitting in a felt donut.
116 mm across, 128 mm tall. The face looks 45° up at you.

Two Feetech STS3032 servos hide inside the round bottom (the "ball"):

- **Turn**, ±90°: the pan servo hangs upside down on a short post that rises
  from the base, so the servo and everything above it turns.
- **Look up and down**, ±15°: the tilt servo sits on the pan servo; the body
  hangs on its horn.

Both motions turn the ball about its own centre, so the gap to the donut
stays even while Flo moves. Every pose from −90° to +90° and −15° to +15°
is checked for clashes when the model is built.

| | |
|---|---|
| ![Moves](renders/motion.png) | ![Inside](renders/section.png) |
| ![Colours](renders/colours.png) | ![A sale](renders/sale.png) |

## Print: 9 parts

All files are in `out/`. Layer 0.2 mm (0.16 mm for the two body parts, for
smoother curves), 3 walls, 15% gyroid infill.

| File | Part | Material | Lay it | Supports |
|---|---|---|---|---|
| `print_body_upper.stl` | Upper body with the face opening | Matte PLA, body colour | On its skirt, face up | Only under the rim at the seam |
| `print_body_cup.stl` | Lower ball | Matte PLA, body colour | Upside down, on its rim | Tree supports for the bosses inside |
| `print_face_ring.stl` | Black ring round the display | Matte black PLA | Front face down | None |
| `print_display_clips.stl` | 3 clips that hold the display | Any | Flat | None |
| `print_button_cap.stl` | Mute button cap | White PLA | Flange down | None |
| `print_yoke.stl` | Holds the body on the tilt servo | PETG or PLA+ | Bridge down | For the two tabs |
| `print_platform.stl` | Turns with pan, carries the tilt servo | PETG or PLA+ | Plate down | For the pin arm |
| `print_donut.stl` | Felt donut | Matte PLA, a darker shade | Flat side down | None (the 13 mm roof inside bridges) |
| `print_plinth.stl` | Tray: post, speaker grille, USB-C slot | White PLA | Flat side down | None |

**The felt look:** print the donut with *fuzzy skin* on the outside walls
(thickness 0.3 mm, point distance 0.4 mm). For real felt, flock it: brush on
flock adhesive and sift on nylon flock in the same colour.

## Buy: everything, in one go

Nothing needs soldering: every joint plugs in, screws down or clamps in a lever
connector. Flo has one button, mute, on the back: a printed plunger that presses
the board's own BOOT button. Everything else is touch on the face.

**Main parts**

| Part | Exact item | Shop | Price seen |
|---|---|---|---|
| Display board | Waveshare **ESP32-S3-Touch-AMOLED-1.75**: no "-B", "-G" or "1.75C" in the title; no case, no GPS | rees52 | as listed (about ₹3,800) |
| Servos | Feetech **STS3032**, 2 | Evelta | ₹2,775 each with GST |
| Servo adapter | Waveshare **Bus Servo Adapter (A)**, 42 × 33 mm (not the ESP32 servo driver) | ThinkRobotics | ₹500 |
| Presence radar | Hi-Link **HLK-LD2410C** | Robosap | ₹365 + GST |

**Small parts**

| Part | How many | For | Shop, price seen |
|---|---|---|---|
| USB-C power adapter, 5.1 V 3 A (the official Raspberry Pi 4 15.3 W supply) | 1 | Power; two servos can draw 2.4 A together | Robu, about ₹800 |
| [USB-C to screw-terminal adapter with LED](https://www.amazon.in/Terminal-Adapter-Indicator-Connector-Electronics/dp/B0H1JB6XG3) (CCTL 05, pack of 3) | 1 pack | Power in, at the back | Amazon.in |
| [Adafruit Pixel Shifter (6066)](https://www.fabtolab.com/adafruit-6066-pixel-shifter-addressable-leds): screw terminals, 25.5 × 15 mm | 1 | Lifts the board's 3.3 V light signal to 5 V | Fab.to.Lab, ₹540 |
| [WAGO 221-415](https://robu.in/product/wago-221-415-5-conductor-lever-connector/) lever connector, 5 ways | 5 | The 5 V and GND hub, and the board's power lead | Robu, ₹99 each |
| [Capacitor, 1,000 µF 16 V](https://robu.in/product/eky-160ell102mj16s-chemi-con-1000uf-16v-%C2%B120-plugin/) (Chemi-Con EKY-160ELL102MJ16S) | 2 (1 spare) | Keeps the 5 V steady; its legs clamp in the hub | Robu, ₹24 |
| [Schottky diode 1N5822](https://robu.in/?p=579817), 3 A | 1 (pack of 10) | Keeps Flo's power and your computer's USB from feeding each other | Robu, ₹59 a pack |
| [Speaker: 2030 Cavity Speaker Type B](https://evelta.com/2030-cavity-speaker-type-b-8-2w-high-quality-sound/), 8 Ω 2 W, 30 × 20 × 6.8 mm, 2-pin 1.25 mm plug | 1 | Flo's voice: sealed box built in, plugs straight into the board | Evelta, ₹153 |
| [WS2812B light strip](https://www.electronicscomp.com/1m-ws2812b-5v-addressable-rgb-non-waterproof-led-strip-light-60leds-per-meter), 5 V, 60 LEDs/m, not waterproof | 1 m (35 cm used) | Glow under the base | ElectronicsComp, ₹620 |
| JST-SM 3-pin pigtail, [female](https://quartzcomponents.com/products/jst-sm-3-pin-2517-2518-connector-male-female-1-pair) and [male](https://quartzcomponents.com/products/jst-sm-3-pin-connector-male) (strips vary) | 2 of each | Plugs into the strip; its bare leads go to the hub and the shifter | Quartz Components, ₹7 each |
| [Jumper wires, female to female, 30 cm](https://www.electronicscomp.com/tools-connectors/wires-cables/dupont-jumper-cable/female-to-female-dupont-line-40-pin-30cm) | 1 strip of 40 | Board to radar and servo adapter | ElectronicsComp, ₹58 + GST |
| [Jumper wires, male to female, 30 cm, 24 AWG](https://www.amazon.in/REES52-Solderless-Multicolored-Compatible-Electronic/dp/B0DR94YL1Q) (REES52) | 1 strip of 40 | Cut, their bare ends clamp in the hub | Amazon.in |
| Stranded wire, 22 AWG, red and black | 1 m each | USB-C adapter to the hub, hub to the servo adapter | Robu, about ₹60 |
| Neodymium magnets, 6 × 3 mm | 10 (6 used) | Hold the upper body on the cup | about ₹250 |
| Self-tapping screws: M2 × 6 (11), M2 × 8 (4), M2.5 × 8 (2), M3 × 16 (4) | 1 kit, plus M3 × 16 if the kit stops at 12 mm | | about ₹400 |
| Steel dowel pin, 3 × 10 mm | 1 (a small pack) | The tilt's other side turns on it | about ₹150 |
| Self-adhesive rubber feet, 10 × 3 mm | 4 | Under the plinth | about ₹80 |
| Stick-on wheel weights or steel washers | about 200 g | Inside the donut, so Flo never tips | about ₹150 |
| Super glue and hot-glue sticks | | Magnets; holds the boards in place | about ₹100 |

Prices are from search results (the shop pages could not be opened from here), and some are
months old: check them in the cart.

**Print:** the 9 files in `out/`, at a print shop, after the parts arrive and are
measured (below) and the body is redrawn for these parts (see "Not done yet").

**Tools,** if you don't have them: small screwdrivers, a wire stripper, a glue gun,
and a USB-C data cable for your computer. No soldering iron.

Altogether about ₹16,000–18,000 with printing.

**When the parts arrive, check three things:**

- The board's 8-pin header (H2) has pins. If it is only holes, those pins are the
  one joint that needs soldering; an electronics repair shop does it in minutes.
- The speaker's plug fits the board's speaker socket. The speaker's listing calls
  it "PH1.25", the board's "MX1.25": both are 1.25 mm, 2 pins.
- The USB-C adapter's LED lights with the Pi supply plugged in. If it stays dark,
  the adapter lacks the resistors that supply needs: use a 5 V 3 A barrel-plug
  supply and a screw-terminal DC jack instead.

## Wiring, no solder

Two WAGO connectors joined by a short wire make the 5 V rail; two more make GND;
the fifth joins the diode to the board's power lead. Strip each wire 11 mm, lift
the lever, push the wire in, close the lever.

Go by the labels printed beside the board's 8 pins: Waveshare's written pin list
has them in a different order.

| From | To | With |
|---|---|---|
| USB-C adapter, + and − | 5 V and GND | 22 AWG wire |
| 5 V and GND | Servo adapter's screw terminal | 22 AWG wire |
| 5 V and GND | Capacitor: the striped leg to GND | Its own legs, at least 12 mm |
| 5 V and GND | Light strip | JST-SM pigtail; its data lead goes to the shifter's output |
| 5 V and GND | Shifter's power terminals, radar's VCC and GND, board's GND | Male-to-female jumpers, male end cut off; the board's goes up the post |
| 5 V | Diode's plain end; its striped end goes in the fifth WAGO | Its own legs |
| Fifth WAGO | Board's VBUS | Male-to-female jumper, male end cut off, up the post |
| Board's IO16 | Shifter's input | Male-to-female jumper, male end in the terminal |
| Board's TXD and RXD | Radar's RX and TX, in that order | Female-to-female jumpers |
| Board's IO17 and IO18 | Servo adapter's RX and TX, in that order | Female-to-female jumpers |
| Board's speaker socket | Speaker | Its own plug |

Cut the strip at 35 cm from the end with the connector, on the copper pads.

## Put it together

1. **Servos first.** With the adapter on USB, give the pan servo ID 1 and the
   tilt servo ID 2, and move both to centre (position 2048). Fit the horns
   only at centre.
2. **Base.** Glue the weight into the donut. Tape the radar to the inside of
   the front wall, tilted 30° up. Glue the speaker into its ring over the
   grille, all round, so it seals. Put the USB-C board in the back slot and
   the servo adapter in the tray on Flo's left. Stick the light strip round
   the outside of the plinth, starting at the back. Bring all wires to the
   post. Screw the plinth to the donut (4 × M3 × 16) and stick on the feet.
3. **Cup.** Drop the cup into the donut's seat.
4. **Pan.** Screw the pan horn on top of the post (4 × M2 × 6). Push the pan
   servo, upside down, onto the horn; fit its centre screw from below,
   through the hollow post.
5. **Platform.** Screw the platform onto the pan servo's ears (2 × M2 × 8),
   then the tilt servo onto the platform's posts (2 × M2 × 8).
6. **Tilt.** Fit the tilt horn. Screw the yoke's left arm to it (4 × M2 × 6)
   and push the pin through the right arm into the platform. Screw the yoke's
   tabs to the cup (2 × M2.5 × 8). The cup now moves with the servos.
7. **Wires.** From the base up through the window in the post, then a loose
   loop round the pan servo (it needs room to turn 90° each way) and up to
   the head.
8. **Face.** Put the display in the black ring, glass forward, and fit the 3
   clips (3 × M2 × 6). Plug in the wires and the speaker. Press the ring into
   the upper body until it sits on the ledge. Fit the button cap and the
   switch from inside.
9. **Close.** Press 3 magnets into the cup and 3 into the upper body. Check
   that they pull, not push, then glue them. Set the upper body on: it
   clicks into place.

## Measure when the parts arrive

The sizes below come from datasheets and listings. Measure the real parts,
change the numbers at the top of `flo_body.py`, and run it again. It checks
every pose for clashes and writes new print files.

| What | In `flo_body.py` | Now |
|---|---|---|
| Display glass diameter and module depth | `DISP_D`, `DISP_T` | 49 mm, 11 mm |
| Where the display's two mics are | `MIC_ANGLES` | Left and right of the face |
| Servo case, ears, shaft offset | `SV_L`, `SV_W`, `SV_H`, `SV_EAR_*`, `SV_OFF` | 23.2 × 12.1 × 22.5 mm |
| Round horn: diameter, screw circle | `HORN_D`, `HORN_HOLE_R` | 20 mm, 7 mm radius |
| Speaker | `speaker()` | 30 × 20 × 6.8 mm |
| USB-C adapter and shifter | (base tray) | Shifter 25.5 × 15 × 10.2 mm; adapter not listed |
| The board's BOOT button | (mute plunger) | Where it sits on the board's edge |

## Files

- `flo_body.py`: the model. Needs Python 3.10+ and CadQuery 2.8
  (`pip install cadquery`). `python3 flo_body.py` builds, checks and exports;
  add `--quick` to only build and check.
- `out/print_*.stl`, `out/print_*.step`: the parts to print.
- `out/ref_*.stl`: bought parts as simple shapes, for the checks and pictures.
- `out/flo_body_assembly.step`: everything together, for any CAD program.
- `render/`: makes the pictures. Run `npm install` and
  `npx playwright install chromium` in it once, then for example
  `node shoot.cjs ../renders lavender="view=hero&colour=lavender"`.
  Views: `hero`, `section`, `plain`. Also `colour`, `eyes` (`idle`, `sale`,
  `sleepy`), `pan`, `tilt`, `cam`, `target`, `fov`, `w`, `h`.

## Not done yet

- The print files are not yet redrawn for the no-solder parts, and steps 2 and 8 of
  "Put it together" change with them. Before printing:
  - move the speaker into the head beside the board, with a small grille (its lead is
    about 12 cm, too short to reach the base);
  - make room in the base tray for the USB-C adapter, the shifter and the 5 WAGOs;
  - turn the button cap into a plunger that presses the board's BOOT button (GPIO0),
    once the button's place is measured.
- The prints have not been test-fitted.
- The face ring is a press fit.
- The cable loop round the pan servo is not modelled.

## For the firmware

- Radar: set its range to about 1.5 m and count only someone nearer than 1.2 m as
  you, so people walking past don't keep Flo talking. Tune it at the desk.
- Screen: an AMOLED can burn in. Move the face slowly by about 30 px, dim it in
  quiet hours, and turn it off when nobody has been there for a while; a sale
  still shows its card.
- Servos: each can draw 1.2 A when stalled, so set a torque limit.
- The radar uses the board's TXD and RXD, so the console moves to USB.
- Load the firmware once before closing the head; later updates come over Wi-Fi.
