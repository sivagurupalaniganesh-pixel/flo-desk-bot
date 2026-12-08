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

Flo has one button: mute, on the back (a tactile switch under the printed
cap). Everything else is touch on the face, so there are no other buttons.

**Main parts**

| Part | Exact item | Shop | Price seen |
|---|---|---|---|
| Display board | Waveshare **ESP32-S3-Touch-AMOLED-1.75**: no "-B", "-G" or "1.75C" in the title; no case, no GPS | rees52 | as listed (about ₹3,800) |
| Servos | Feetech **STS3032**, 2 | Evelta | ₹2,775 each with GST |
| Servo adapter | Waveshare **Bus Servo Adapter (A)**, 42 × 33 mm (not the ESP32 servo driver) | ThinkRobotics | ₹500 |
| Presence radar | Hi-Link **HLK-LD2410C** | Robosap | ₹365 + GST |

**Small parts.** One cart at Robu.in; Amazon.in for anything out of stock.

| Part | How many | For | About |
|---|---|---|---|
| USB-C power adapter, 5.1 V 3 A (the official Raspberry Pi 4 15.3 W supply) | 1 | Power; two servos can draw 2.4 A together | ₹800 |
| USB-C socket board **with 5.1 kΩ resistors** (without them a USB-C adapter gives no power) | 2 (1 spare) | Power in, at the back | ₹100 |
| Capacitor, 1,000 µF 16 V | 2 | Keeps the 5 V steady at the servos and the light | ₹30 |
| Speaker, 40 mm, 4 Ω 3 W (the common kind, about 20 mm deep) | 1 | Flo's voice | ₹250 |
| MX1.25 2-pin cable | 1 pack | Speaker to the board | ₹80 |
| WS2812B light strip, 5 V, 60 LEDs/m, 10 mm wide, not waterproof | 1 m (35 cm used) | Glow under the base | ₹550 |
| SN74AHCT125N chip (DIP-14) | 1 | Lifts the board's 3.3 V light signal to 5 V | ₹80 |
| Resistor, 330 Ω | 2 | In the light's signal wire | ₹10 |
| Small perfboard, 5 × 7 cm | 1 | Holds the chip and the 5 V joints | ₹40 |
| Tactile switch, 12 × 12 × 7.3 mm | 5 (1 used) | Mute button | ₹40 |
| Jumper wires, female to female, 30 cm | 1 strip of 40 | Board, radar, servo adapter | ₹120 |
| Silicone wire, 28 AWG, or a 10-core flexible cable | 1 m | From the base up into the head | ₹150 |
| Heat-shrink tube set | 1 | Covers the joints | ₹120 |
| Neodymium magnets, 6 × 3 mm | 10 (6 used) | Hold the upper body on the cup | ₹250 |
| Self-tapping screws: M2 × 6 (11), M2 × 8 (4), M2.5 × 8 (2), M3 × 16 (4) | 1 kit, plus M3 × 16 if the kit stops at 12 mm | | ₹400 |
| Steel dowel pin, 3 × 10 mm | 1 (a small pack) | The tilt's other side turns on it | ₹150 |
| Self-adhesive rubber feet, 10 × 3 mm | 4 | Under the plinth | ₹80 |
| Stick-on wheel weights or steel washers | about 200 g | Inside the donut, so Flo never tips | ₹150 |
| Super glue and hot-glue sticks | | Magnets; seals the speaker | ₹100 |

**Print:** the 9 files in `out/`, at a print shop. Print after the parts
arrive and are measured (below).

**Tools,** if you don't have them: a soldering iron with solder, small
screwdrivers, a glue gun, and a USB-C data cable for your computer.

Altogether about ₹15,000–17,500 with printing.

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
| Speaker depth | `speaker()` | 5.6 mm |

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

- The base is drawn for a slim 6 mm speaker, but the 40 mm speakers sold in
  India are about 20 mm deep. To redraw for one, with a sealed box behind it.
- The mute switch has no header pin left (the radar, the servos and the light
  use all five): wire it across the board's BOOT button (GPIO0). Check on the
  bench.
- The prints have not been test-fitted.
- The face ring is a press fit; the mute switch has no printed holder.
- The cable loop round the pan servo is not modelled.
