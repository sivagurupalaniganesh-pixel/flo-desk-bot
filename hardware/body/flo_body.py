#!/usr/bin/env python3
"""Flo's body, version 1: a parametric model in CadQuery.

Flo is a matte bent tube with a round black face on its slanted top. Its round
bottom (the "ball") sits in a felt donut. Two Feetech STS3032 servos hide
inside the ball:
  - pan (turn): the servo hangs upside down. Its horn is screwed to a short
    post that rises from the base, so the servo, and everything above it,
    turns on that horn.
  - tilt (nod): sits on the pan servo. Its shaft runs left-right through the
    ball, and the body hangs on its horn.
Both motions turn the ball about (nearly) its own centre, so the gap to the
donut stays the same while Flo moves.

Run:  python3 flo_body.py            # build, check fits, export STEP + STL
      python3 flo_body.py --quick    # build and check only

Axes: X forward (towards the person), Y to Flo's left, Z up; the desk is
Z = 0. All sizes in mm. Sizes marked (M) are from datasheets and listings:
measure the real parts when they arrive and change them here.
"""
import json
import math
import os
import sys

import cadquery as cq

# ----------------------------------------------------------------------------
# Parameters
# ----------------------------------------------------------------------------
# Body
R_T = 36.0          # tube radius (72 mm across)
WALL = 2.0          # shell wall
BEND_R = 50.0       # bend radius of the tube's centre line
BEND_DEG = 45.0     # the top bends forward this much: the face looks 45 deg up
Z_C = 50.0          # centre of the ball, above the desk
STRAIGHT = 18.0     # straight tube from the ball's centre to the bend
OPEN_DEG = 40.0     # the hole under the ball (half angle from straight down)
SEAM_UP = 2.0       # the cup / upper seam, above the ball's centre
TILT = 15.0         # nod range, +/- degrees
PAN = 90.0          # turn range, +/- degrees

# Face (the round display under a black ring)
FACE_INSET = 0.6    # the black face sits this far inside the rim
RIM_R = 1.5         # soft round on the rim round the face
RING_T = 3.0        # black face ring thickness
DISP_D = 49.0       # (M) display glass diameter
DISP_T = 11.0       # (M) display module, glass front to the back of its parts
DISP_ACTIVE = 44.5  # 1.75" round, 466 x 466
MIC_ANGLES = (0.0, 180.0)   # (M) mic pinholes, degrees around the face (0 = Flo's left)
BUTTON_PHI = 20.0   # mute button: how far up the back of the bend, degrees

# Base (the felt donut) and its plinth
BASE_R = 58.0       # 116 mm across
BASE_TOP = 36.0
BASE_BOT = 13.0     # the donut floats this high; the plinth below glows
FILLET_TOP = 11.5
FILLET_BOT = 5.0
LIP_GAP = 2.5       # between the ball and the donut's seat
BASE_WALL = 2.4
PLINTH_R = 52.5
FEET = 3.0          # rubber feet
SPEAKER_D = 40.0    # 40 mm slim speaker, fires down under the base
SPEAKER_AT = (0.0, -30.5)

# STS3032 servo (M): 23.2 x 12.1 x 28.5 mm, 20 g
SV_L, SV_W, SV_H = 23.2, 12.1, 22.5     # case
SV_SPLINE = 6.0                         # spline boss above the case
SV_OFF = 5.55                           # shaft from the case centre, along L
SV_EAR_SPAN, SV_EAR_T, SV_EAR_Z = 32.5, 2.5, 16.0   # ears: span, thickness, height
SV_EAR_HOLES = 28.0                     # ear hole spacing
HORN_D, HORN_T, HORN_HOLE_R = 20.0, 2.0, 7.0        # (M) round horn

# Derived heights of the motion stack
Z_HORN = 17.5                           # pan horn: its bottom = top of the post
Z_PAN_FACE = Z_HORN + 6.5               # pan servo's spline face (it hangs upside down)
Z_PAN_TOP = Z_PAN_FACE + SV_H           # its far end, where the platform sits
PLATE_T = 2.5
Z_TILT = Z_PAN_TOP + PLATE_T + 0.4 + SV_W / 2   # tilt axis
Z_SEAM = Z_C + SEAM_UP
TAB_Z = Z_SEAM - 7.5                    # yoke tabs sit on the cup's bosses here
Z_BEND = Z_C + STRAIGHT

TH = math.radians(BEND_DEG)
FACE_C = cq.Vector(BEND_R * (1 - math.cos(TH)), 0, Z_BEND + BEND_R * math.sin(TH))
FACE_N = cq.Vector(math.sin(TH), 0, math.cos(TH))
FACE_PLANE = cq.Plane(origin=FACE_C, xDir=(0, 1, 0), normal=FACE_N.toTuple())


def W(shape):
    """Wrap a raw solid in a Workplane."""
    return cq.Workplane("XY").newObject([shape])


def box(x0, x1, y0, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0))


def cyl(r, z0, z1, x=0.0, y=0.0):
    return cq.Workplane("XY").circle(r).extrude(z1 - z0).translate((x, y, z0))


def ycyl(r, y0, y1, x=0.0, z=0.0):
    """A cylinder along Y."""
    return cq.Workplane("XZ").circle(r).extrude(-(y1 - y0)).translate((x, y0, z))


def sphere(r, z=Z_C):
    return cq.Workplane("XY").sphere(r).translate((0, 0, z))


def on_face(wp_fn, depth=0.0):
    """Build something in face coordinates (x right as you look at Flo, y up the face,
    z out of the face), `depth` mm behind the end of the tube."""
    plane = cq.Plane(origin=(FACE_C - FACE_N * depth).toTuple(), xDir=(0, 1, 0), normal=FACE_N.toTuple())
    return wp_fn(cq.Workplane(plane))


# ----------------------------------------------------------------------------
# Body shell: ball + straight tube + bend
# ----------------------------------------------------------------------------
def tube_solid(r, extra_deg=0.0):
    ball = sphere(r)
    straight = cyl(r, Z_C, Z_BEND)
    bend = (cq.Workplane("XY", origin=(0, 0, Z_BEND)).circle(r)
            .revolve(BEND_DEG + extra_deg, (BEND_R, 0, 0), (BEND_R, 1, 0)))
    return ball.union(straight).union(bend)


def bottom_cone(half_deg, depth=60.0):
    rr = depth * math.tan(math.radians(half_deg))
    return W(cq.Solid.makeCone(0, rr, depth, cq.Vector(0, 0, Z_C), cq.Vector(0, 0, -1)))


def body_shell():
    outer = tube_solid(R_T)
    rim = [e for e in outer.edges().vals()
           if e.geomType() == "CIRCLE" and (e.Center() - FACE_C).Length < 1.0]
    outer = outer.newObject(rim).fillet(RIM_R)
    inner = tube_solid(R_T - WALL, extra_deg=4.0)
    shell = outer.cut(inner).cut(bottom_cone(OPEN_DEG))
    # ledge inside the end of the tube that the black face ring sits on
    ledge = on_face(lambda w: w.circle(R_T - WALL + 0.5).circle(R_T - WALL - 3.2).extrude(-1.5),
                    depth=FACE_INSET + RING_T)
    shell = shell.union(ledge.intersect(outer))
    # mute button on the back of the bend: hole + a seat for the switch inside
    ph = math.radians(BUTTON_PHI)
    c = cq.Vector(BEND_R * (1 - math.cos(ph)), 0, Z_BEND + BEND_R * math.sin(ph))
    out = cq.Vector(-math.cos(ph), 0, math.sin(ph))
    bplane = cq.Plane(origin=(c + out * (R_T + 1)).toTuple(), xDir=(0, 1, 0), normal=out.toTuple())
    seat = cq.Workplane(bplane).circle(11.5).circle(9.0).extrude(-9.0).intersect(outer)
    hole = cq.Workplane(bplane).circle(7.0).extrude(-12.0)
    return shell.union(seat).cut(hole), outer


def split_body(shell, outer):
    big = 400
    cup = shell.intersect(box(-big, big, -big, big, -10, Z_SEAM))
    upper = shell.intersect(box(-big, big, -big, big, Z_SEAM, 300))
    ri = R_T - WALL
    # upper: a skirt that drops inside the cup's rim
    skirt = cyl(ri - 0.35, Z_SEAM - 4, Z_SEAM).cut(cyl(ri - 1.8, Z_SEAM - 5, Z_SEAM + 5))
    collar = cyl(ri + 0.5, Z_SEAM, Z_SEAM + 2).cut(cyl(ri - 1.8, Z_SEAM - 1, Z_SEAM + 3))
    upper = upper.union(skirt).union(collar.intersect(outer))
    # three magnets (6 x 3 mm) hold the upper body on the cup
    for a in (0.0, 120.0, 240.0):
        up_boss = (box(ri - 7.5, ri - 0.35, -4.5, 4.5, Z_SEAM - 4, Z_SEAM + 1.5)
                   .rotate((0, 0, 0), (0, 0, 1), a))
        up_pocket = cyl(3.1, Z_SEAM - 4.1, Z_SEAM - 0.8, x=ri - 4.3).rotate((0, 0, 0), (0, 0, 1), a)
        upper = upper.union(up_boss.intersect(outer)).cut(up_pocket)
        cup_boss = (box(ri - 7.5, ri + 1.5, -4.5, 4.5, Z_SEAM - 13, Z_SEAM - 4.4)
                    .rotate((0, 0, 0), (0, 0, 1), a))
        cup_pocket = cyl(3.1, Z_SEAM - 7.7, Z_SEAM - 4.3, x=ri - 4.3).rotate((0, 0, 0), (0, 0, 1), a)
        cup = cup.union(cup_boss.intersect(outer)).cut(cup_pocket)
    # two bosses the tilt yoke is screwed to (M2.5 self-tapping, from above)
    for a in (90.0, 270.0):
        b = box(ri - 7.0, ri + 1.5, -4.0, 4.0, TAB_Z - 10, TAB_Z).rotate((0, 0, 0), (0, 0, 1), a)
        h = cyl(1.05, TAB_Z - 8, TAB_Z + 1, x=ri - 3.5).rotate((0, 0, 0), (0, 0, 1), a)
        cup = cup.union(b.intersect(outer)).cut(h)
    return cup, upper


# ----------------------------------------------------------------------------
# Face: black ring, display, the clips that hold the display
# ----------------------------------------------------------------------------
def face_ring():
    r_o = R_T - WALL - 0.2
    ring = on_face(lambda w: w.circle(r_o).circle(DISP_D / 2 + 0.15).extrude(-RING_T), depth=FACE_INSET)
    for a in (90.0, 210.0, 330.0):
        x, y = 28.0 * math.cos(math.radians(a)), 28.0 * math.sin(math.radians(a))
        boss = on_face(lambda w: w.center(x, y).circle(2.6).extrude(-(DISP_T - RING_T)), depth=FACE_INSET + RING_T)
        pilot = on_face(lambda w: w.center(x, y).circle(0.8).extrude(-9.0), depth=FACE_INSET + RING_T + 1)
        ring = ring.union(boss).cut(pilot)
    for a in MIC_ANGLES:
        x, y = 29.0 * math.cos(math.radians(a)), 29.0 * math.sin(math.radians(a))
        ring = ring.cut(on_face(lambda w: w.center(x, y).circle(0.5).extrude(-RING_T - 2), depth=FACE_INSET - 1))
    return ring


def display():
    """The Waveshare 1.75" module as a simple puck (glass + board)."""
    return on_face(lambda w: w.circle(DISP_D / 2).extrude(-DISP_T), depth=FACE_INSET)


def display_clips():
    """Three small clips, screwed to the ring's bosses, press on the back edge of
    the display board (M2 x 6 self-tapping screws)."""
    clips = None
    d0 = FACE_INSET + DISP_T                 # back of the display = end of the bosses
    for a in (90.0, 210.0, 330.0):
        ar = math.radians(a)
        u, v = math.cos(ar), math.sin(ar)
        pts = [(23.0 * u - 2.5 * v, 23.0 * v + 2.5 * u), (31.0 * u - 2.5 * v, 31.0 * v + 2.5 * u),
               (31.0 * u + 2.5 * v, 31.0 * v - 2.5 * u), (23.0 * u + 2.5 * v, 23.0 * v - 2.5 * u)]
        bar = on_face(lambda w: w.polyline(pts).close().extrude(-2.0), depth=d0)
        hole = on_face(lambda w: w.center(28.0 * u, 28.0 * v).circle(1.1).extrude(-3.0), depth=d0 - 0.5)
        c = bar.cut(hole)
        clips = c if clips is None else clips.union(c)
    return clips


def button_cap():
    ph = math.radians(BUTTON_PHI)
    c = cq.Vector(BEND_R * (1 - math.cos(ph)), 0, Z_BEND + BEND_R * math.sin(ph))
    out = cq.Vector(-math.cos(ph), 0, math.sin(ph))
    bplane = cq.Plane(origin=(c + out * (R_T - 0.4)).toTuple(), xDir=(0, 1, 0), normal=out.toTuple())
    cap = cq.Workplane(bplane).circle(6.2).extrude(-3.0)
    flange = cq.Workplane(bplane).workplane(offset=-3.0).circle(8.5).extrude(-1.2)
    return cap.union(flange)


# ----------------------------------------------------------------------------
# Servos (simple shapes for fit checks and pictures)
# ----------------------------------------------------------------------------
def servo(spline_dir, l_dir, origin):
    """A servo whose spline tip is at `origin`, pointing along `spline_dir`,
    with its long side along `l_dir` (the case reaches back along -l_dir
    from the shaft)."""
    s = cq.Vector(*spline_dir).normalized()
    ldir = cq.Vector(*l_dir).normalized()
    wdir = s.cross(ldir)
    o = cq.Vector(*origin)
    face = o - s * SV_SPLINE                    # spline face of the case
    centre = face - s * (SV_H / 2) - ldir * SV_OFF

    def oriented_box(c, a, b, h):
        plane = cq.Plane(origin=c.toTuple(), xDir=ldir.toTuple(), normal=s.toTuple())
        return cq.Workplane(plane).rect(a, b).extrude(h / 2, both=True)

    case = oriented_box(centre, SV_L, SV_W, SV_H)
    ear_c = face - s * (SV_H - SV_EAR_Z - SV_EAR_T / 2) - ldir * SV_OFF
    ears = oriented_box(ear_c, SV_EAR_SPAN, SV_W, SV_EAR_T)
    spline_plane = cq.Plane(origin=face.toTuple(), xDir=ldir.toTuple(), normal=s.toTuple())
    spline = cq.Workplane(spline_plane).circle(3.0).extrude(SV_SPLINE)
    horn = cq.Workplane(cq.Plane(origin=(o - s * 1.5).toTuple(), xDir=ldir.toTuple(),
                                 normal=s.toTuple())).circle(HORN_D / 2).extrude(HORN_T)
    return case.union(ears).union(spline), horn, wdir


def pan_servo():
    # hangs upside down: spline points down into the horn on the post
    return servo((0, 0, -1), (1, 0, 0), (0, 0, Z_HORN + 0.5))


def tilt_servo():
    # shaft to Flo's left (+Y), long side along X, at the tilt axis
    return servo((0, 1, 0), (1, 0, 0), (0, 14.0, Z_TILT))


# ----------------------------------------------------------------------------
# Platform (turns with pan; carries the tilt servo) and yoke (body side)
# ----------------------------------------------------------------------------
EAR_X = (-SV_OFF - SV_EAR_HOLES / 2, -SV_OFF + SV_EAR_HOLES / 2)   # ear holes along X


def platform():
    z0, z1 = Z_PAN_TOP, Z_PAN_TOP + PLATE_T
    plate = box(-17.6, 6.6, -19.8, 8.0, z0, z1)
    for ex in EAR_X:
        plate = plate.union(box(ex - 2.7, ex + 2.7, -4.0, 4.0, z0, z1))
    # legs down to the pan servo's ears (screws go up through the ears)
    ear_top = Z_PAN_FACE + SV_H - SV_EAR_Z          # pan ears hang below the plate
    for ex in EAR_X:
        leg = box(ex - 2.2, ex + 2.2, -4.0, 4.0, ear_top, z0)
        plate = plate.union(leg).cut(cyl(0.8, ear_top - 1, ear_top + 8, x=ex))
    # posts up to the tilt servo's ears (ears face +Y, screws along -Y)
    for ex in EAR_X:
        post = box(ex - 2.2, ex + 2.2, -4.0, 1.4, z1, Z_TILT + SV_W / 2)
        plate = plate.union(post).cut(ycyl(0.8, -4.5, 2.0, x=ex, z=Z_TILT))
    # idler arm on the right (-Y): a 3 mm steel pin turns in it
    arm = box(-6.0, 6.0, -19.8, -16.8, z0, Z_TILT).union(ycyl(6.0, -19.8, -16.8, z=Z_TILT))
    plate = plate.union(arm).cut(ycyl(1.6, -25, -15, z=Z_TILT))
    return plate


def yoke():
    yl0, yl1 = 14.6, 17.6          # left arm: screwed to the tilt horn
    yr0, yr1 = -23.8, -20.8        # right arm: turns on the pin
    top = Z_TILT + 10.5
    left = ycyl(11.0, yl0, yl1, z=Z_TILT).union(box(-6.0, 6.0, yl0, yl1, TAB_Z, top + 3))
    for k in range(4):
        a = math.radians(45 + 90 * k)
        left = left.cut(ycyl(1.1, yl0 - 1, yl1 + 1, x=HORN_HOLE_R * math.cos(a),
                             z=Z_TILT + HORN_HOLE_R * math.sin(a)))
    left = left.cut(ycyl(2.8, yl0 - 1, yl1 + 1, z=Z_TILT))     # reach the horn screw
    right = ycyl(7.0, yr0, yr1, z=Z_TILT).union(box(-6.0, 6.0, yr0, yr1, TAB_Z, top + 3))
    right = right.cut(ycyl(1.6, yr0 - 1, yr1 + 1, z=Z_TILT))
    bridge = box(-6.0, 6.0, yr0, yl1, top, top + 3)
    ri = R_T - WALL
    tab_l = box(-4.0, 4.0, yl0, ri - 0.6, TAB_Z, TAB_Z + 3).cut(cyl(1.4, TAB_Z - 1, TAB_Z + 4, y=ri - 3.5))
    tab_r = box(-4.0, 4.0, -(ri - 0.6), yr1, TAB_Z, TAB_Z + 3).cut(cyl(1.4, TAB_Z - 1, TAB_Z + 4, y=-(ri - 3.5)))
    return left.union(right).union(bridge).union(tab_l).union(tab_r)


# ----------------------------------------------------------------------------
# Base: the felt donut (core) and the plinth (tray with post, speaker, lights)
# ----------------------------------------------------------------------------
def _arc_mid(cx, cz, r, a0, a1):
    m = math.radians((a0 + a1) / 2)
    return (cx + r * math.cos(m), cz + r * math.sin(m))


def donut():
    rs = R_T + LIP_GAP                          # the seat follows the ball
    zt, zb, fr, fb, R = BASE_TOP, BASE_BOT, FILLET_TOP, FILLET_BOT, BASE_R
    # rounded lip where the seat meets the top
    rho = 3.0
    zc = zt - rho
    rc = math.sqrt((rs + rho) ** 2 - (Z_C - zc) ** 2)
    k = rs / (rs + rho)
    tpx, tpz = rc * k, Z_C + (zc - Z_C) * k
    a_t0 = math.degrees(math.atan2(tpz - zc, tpx - rc))
    r_bot = math.sqrt(rs ** 2 - (Z_C - zb) ** 2)
    a_s0 = math.degrees(math.atan2(tpz - Z_C, tpx))
    a_s1 = math.degrees(math.atan2(zb - Z_C, r_bot))
    prof = (cq.Workplane("XZ").moveTo(r_bot, zb).lineTo(R - fb, zb)
            .threePointArc(_arc_mid(R - fb, zb + fb, fb, -90, 0), (R, zb + fb))
            .lineTo(R, zt - fr)
            .threePointArc(_arc_mid(R - fr, zt - fr, fr, 0, 90), (R - fr, zt))
            .lineTo(rc, zt)
            .threePointArc(_arc_mid(rc, zc, rho, 90, a_t0), (tpx, tpz))
            .threePointArc(_arc_mid(0, Z_C, rs, a_s0, a_s1), (r_bot, zb))
            .close())
    solid = prof.revolve(360, (0, 0, 0), (0, 1, 0))
    # hollow inside: walls 2.4 mm, open underneath (the plinth closes it)
    rw = rs + BASE_WALL
    ri = R - BASE_WALL
    zr = zt - BASE_WALL
    c_top = (R - fr, zt - fr)
    roof = c_top[0] + c_top[1] + (fr - BASE_WALL) * math.sqrt(2)   # x + z on the roof line
    r_w_top = math.sqrt(rw ** 2 - (Z_C - zr) ** 2)
    r_w_bot = math.sqrt(rw ** 2 - (Z_C - (zb - 1)) ** 2)
    a0 = math.degrees(math.atan2(zr - Z_C, r_w_top))
    a1 = math.degrees(math.atan2((zb - 1) - Z_C, r_w_bot))
    x_b = R - fb - BASE_WALL                  # bottom ring the plinth screws into
    cav = (cq.Workplane("XZ").moveTo(r_w_bot, zb - 1).lineTo(x_b, zb - 1).lineTo(x_b, zb + 1)
           .lineTo(ri, zb + 1 + (ri - x_b)).lineTo(ri, roof - ri).lineTo(roof - zr, zr).lineTo(r_w_top, zr)
           .threePointArc(_arc_mid(0, Z_C, rw, a0, a1), (r_w_bot, zb - 1)).close()
           .revolve(360, (0, 0, 0), (0, 1, 0)))
    solid = solid.cut(cav)
    # four pillars for the screws from the plinth (M3 self-tapping)
    for a in (45, 135, 225, 315):
        x, y = 46 * math.cos(math.radians(a)), 46 * math.sin(math.radians(a))
        solid = solid.union(cyl(3.6, zb, zr + 0.5, x, y)).cut(cyl(1.25, zb - 1, zb + 10, x, y))
    return solid


def plinth():
    z0, z1 = FEET, BASE_BOT
    tray = cyl(PLINTH_R, z0, z1).cut(cyl(PLINTH_R - 2.0, z0 + 2.0, z1 + 1))
    # the post the pan horn is screwed to; hollow so the horn screw can be
    # reached from below, with a side window for the cables
    post = cyl(10.0, z0, Z_HORN).cut(cyl(4.0, z0 - 1, Z_HORN + 1))
    post = post.cut(box(-3.0, 3.0, 3.0, 11.0, Z_HORN - 6.0, Z_HORN - 1.5))
    for k in range(4):
        a = math.radians(45 + 90 * k)
        post = post.cut(cyl(0.8, Z_HORN - 6, Z_HORN + 1, x=HORN_HOLE_R * math.cos(a), y=HORN_HOLE_R * math.sin(a)))
    tray = tray.union(post)
    # speaker grille + a ring that locates the speaker
    sx, sy = SPEAKER_AT
    tray = tray.union(cyl(SPEAKER_D / 2 + 1.6, z0 + 2.0, z0 + 3.5, sx, sy)
                      .cut(cyl(SPEAKER_D / 2 + 0.3, z0 + 1.9, z0 + 4, sx, sy)))
    for i in range(-3, 4):
        for j in range(-3, 4):
            if i * i + j * j <= 10:
                tray = tray.cut(cyl(1.1, z0 - 1, z0 + 2.5, sx + 4.2 * i, sy + 4.2 * j))
    # USB-C at the back, under the donut's edge
    tray = tray.cut(box(-PLINTH_R - 1, -PLINTH_R + 3, -4.8, 4.8, z0 + 3.0, z0 + 6.6))
    # screw holes up into the donut
    for a in (45, 135, 225, 315):
        x, y = 46 * math.cos(math.radians(a)), 46 * math.sin(math.radians(a))
        tray = tray.union(cyl(3.6, z0, z1, x, y)).cut(cyl(1.7, z0 - 1, z1 + 1, x, y))
    return tray


# keep-out boxes for the small boards (for pictures and fit checks)
def radar():
    # HLK-LD2410C, 22 x 16 mm, behind the front of the donut, facing 30 degrees up (at a seated person)
    b = box(-2.0, 2.0, -11.0, 11.0, -8.0, 8.0).rotate((0, 0, 0), (0, 1, 0), -30)
    return b.translate((48.5, 0, 25.0))


def speaker():
    sx, sy = SPEAKER_AT
    return cyl(SPEAKER_D / 2, FEET + 2.0, FEET + 7.6, sx, sy)


def usbc():
    return box(-PLINTH_R + 2.7, -PLINTH_R + 14.0, -6.0, 6.0, FEET + 2.0, FEET + 6.6)


def light_strip():
    # WS2812B strip, 10 mm wide, wrapped round the plinth facing out
    return cyl(PLINTH_R + 1.0, FEET + 0.2, FEET + 9.8).cut(cyl(PLINTH_R, FEET, FEET + 11))


def servo_board():
    # Waveshare Bus Servo Adapter (A), 42 x 33 mm (holes 37 x 28, M2.5), lying in
    # the tray on Flo's left; its tall parts (DC jack, terminal) on the outer half
    low = box(-21.0, 21.0, 12.5, 45.5, FEET + 2.5, FEET + 9.5)
    tall = box(-21.0, 21.0, 29.0, 45.5, FEET + 9.5, FEET + 14.0)
    return low.union(tall)


# ----------------------------------------------------------------------------
# Assembly, motion and checks
# ----------------------------------------------------------------------------
def build():
    shell, outer = body_shell()
    cup, upper = split_body(shell, outer)
    pan_case, pan_horn, _ = pan_servo()
    tilt_case, tilt_horn, _ = tilt_servo()
    parts = {
        # body (turns with pan and nods with tilt)
        "body_upper": upper, "body_cup": cup, "face_ring": face_ring(),
        "display_clips": display_clips(), "button_cap": button_cap(), "yoke": yoke(),
        "display": display(), "tilt_horn": tilt_horn,
        # turns with pan only
        "platform": platform(), "pan_servo": pan_case, "tilt_servo": tilt_case,
        # still
        "donut": donut(), "plinth": plinth(), "pan_horn": pan_horn,
        "radar": radar(), "speaker": speaker(), "usb_c": usbc(), "light_strip": light_strip(),
        "servo_board": servo_board(),
    }
    return parts


GROUP = {
    "body": ["body_upper", "body_cup", "face_ring", "display_clips", "button_cap", "yoke", "display", "tilt_horn"],
    "pan": ["platform", "pan_servo", "tilt_servo"],
    "still": ["donut", "plinth", "pan_horn", "radar", "speaker", "usb_c", "light_strip", "servo_board"],
}
PRINTED = ["body_upper", "body_cup", "face_ring", "display_clips", "button_cap", "yoke", "platform", "donut", "plinth"]


def pose(parts, pan=0.0, tilt=0.0):
    """Positive tilt nods forward (face down); positive pan turns to Flo's left."""
    out = {}
    for name, wp in parts.items():
        w = wp
        if name in GROUP["body"]:
            w = w.rotate((0, -1, Z_TILT), (0, 1, Z_TILT), tilt)
        if name in GROUP["body"] or name in GROUP["pan"]:
            w = w.rotate((0, 0, 0), (0, 0, 1), pan)
        out[name] = w
    return out


def overlap(a, b):
    try:
        v = a.intersect(b).val().Volume()
    except Exception:
        return 0.0
    return v


def check(parts):
    print("motion stack: pan horn %.1f, pan servo %.1f..%.1f, tilt axis %.2f (ball centre %.1f)"
          % (Z_HORN, Z_PAN_FACE, Z_PAN_TOP, Z_TILT, Z_C))
    pairs = [("body_cup", "pan_servo"), ("body_cup", "platform"), ("body_cup", "tilt_servo"),
             ("body_cup", "pan_horn"), ("body_cup", "plinth"), ("body_cup", "donut"),
             ("body_upper", "donut"), ("body_upper", "tilt_servo"), ("body_upper", "platform"),
             ("yoke", "platform"), ("yoke", "tilt_servo"), ("yoke", "pan_servo"),
             ("display", "yoke"), ("display", "body_upper"), ("face_ring", "body_upper"),
             ("platform", "pan_horn"), ("pan_servo", "plinth"), ("pan_servo", "donut"),
             ("radar", "donut"), ("speaker", "plinth"), ("usb_c", "plinth"), ("servo_board", "plinth"),
             ("servo_board", "donut"), ("servo_board", "speaker")]
    worst = []
    for pan in (0.0, 90.0):
        for tilt in (-TILT, 0.0, TILT):
            p = pose(parts, pan, tilt)
            for a, b in pairs:
                v = overlap(p[a], p[b])
                if v > 0.05:
                    worst.append((a, b, pan, tilt, v))
    if worst:
        for a, b, pan, tilt, v in worst:
            print("  CLASH %-12s x %-12s pan %+4.0f tilt %+4.0f: %.2f mm3" % (a, b, pan, tilt, v))
    else:
        print("  no clashes at pan 0/90 x tilt -%g/0/+%g" % (TILT, TILT))
    return worst


def bbox(wp):
    b = wp.val().BoundingBox()
    return (b.xmin, b.xmax, b.ymin, b.ymax, b.zmin, b.zmax)


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    parts = build()
    for n, w in parts.items():
        b = bbox(w)
        print("%-14s x %7.1f..%-7.1f y %7.1f..%-7.1f z %6.1f..%-6.1f vol %8.0f mm3"
              % (n, *b, w.val().Volume()))
    clashes = check(parts)
    if "--quick" in sys.argv:
        sys.exit(1 if clashes else 0)
    out = os.path.join(here, "out")
    os.makedirs(out, exist_ok=True)
    for n, w in parts.items():
        kind = "print" if n in PRINTED else "ref"
        cq.exporters.export(w, os.path.join(out, "%s_%s.stl" % (kind, n)), tolerance=0.04, angularTolerance=0.15)
    asm = cq.Assembly()
    for n, w in parts.items():
        asm.add(w, name=n)
    asm.save(os.path.join(out, "flo_body_assembly.step"))
    for n in PRINTED:
        cq.exporters.export(parts[n], os.path.join(out, "print_%s.step" % n))
    geo = {
        "tilt_axis_z": Z_TILT, "ball_centre_z": Z_C, "tilt_max_deg": TILT, "pan_max_deg": PAN,
        "face_centre": list(FACE_C.toTuple()), "face_normal": list(FACE_N.toTuple()),
        "face_inset": FACE_INSET, "display_active_d": DISP_ACTIVE, "display_d": DISP_D,
        "height": bbox(parts["body_upper"])[5], "base_d": 2 * BASE_R,
        "button_phi_deg": BUTTON_PHI, "bend_r": BEND_R, "bend_deg": BEND_DEG, "z_bend": Z_BEND, "r_tube": R_T,
        "radar_centre": [48.5, 0, 25.0], "speaker_centre": [SPEAKER_AT[0], SPEAKER_AT[1], FEET + 4],
    }
    with open(os.path.join(out, "geometry.json"), "w") as f:
        json.dump(geo, f, indent=1)
    print("exported to", out)
