#!/usr/bin/env python3
# hand's virtual mouse: a uinput device for buttons, wheel and nudges.
# Reads one command per line on stdin:
#   down <button> | up <button> | click <button> [n]
#   wheel v|h <n>       (v: + is up; h: + is right)
#   rel <dx> <dy>
# Prints "ready <device>" once the device exists, and "ok" after each command.
import glob
import os
import sys
import time

from evdev import InputDevice, UInput, ecodes as e

BUTTONS = {"left": e.BTN_LEFT, "right": e.BTN_RIGHT, "middle": e.BTN_MIDDLE}

DRY = os.environ.get("HAND_MOUSE_DRY") == "1"


class Dry:
    # For tests: prints the events instead of making a device.
    phys = "dry"
    device = None

    def write(self, typ, code, value):
        names = e.BTN if typ == e.EV_KEY else e.REL
        name = names[code]
        print("event", name[0] if isinstance(name, (list, tuple)) else name, value, flush=True)

    def syn(self):
        pass

    def close(self):
        pass


ui = Dry() if DRY else UInput(
    {
        e.EV_KEY: list(BUTTONS.values()),
        e.EV_REL: [e.REL_X, e.REL_Y, e.REL_WHEEL, e.REL_HWHEEL],
    },
    name="hand virtual mouse",
    phys="hand-%d" % os.getpid(),
)
if not DRY:
    time.sleep(0.3)  # the compositor needs a moment to pick up a new device


def find_node():
    # The /dev/input/event* node of this device (python-evdev does not
    # always know it).
    if DRY:
        return "dry"
    if getattr(ui, "device", None) is not None:
        return ui.device.path
    for node in sorted(glob.glob("/dev/input/event*")):
        try:
            d = InputDevice(node)
            if d.phys == ui.phys:
                return node
        except OSError:
            pass
    return "unknown"


print("ready", find_node(), flush=True)


def press(code, value):
    ui.write(e.EV_KEY, code, value)
    ui.syn()


for line in sys.stdin:
    w = line.split()
    if not w:
        continue
    try:
        if w[0] in ("down", "up"):
            press(BUTTONS[w[1]], 1 if w[0] == "down" else 0)
        elif w[0] == "click":
            n = int(w[2]) if len(w) > 2 else 1
            for i in range(n):
                press(BUTTONS[w[1]], 1)
                time.sleep(0.02)
                press(BUTTONS[w[1]], 0)
                if i < n - 1:
                    time.sleep(0.06)
        elif w[0] == "wheel":
            axis = e.REL_WHEEL if w[1] == "v" else e.REL_HWHEEL
            n = int(w[2])
            step = 1 if n > 0 else -1
            for _ in range(abs(n)):
                ui.write(e.EV_REL, axis, step)
                ui.syn()
                time.sleep(0.03)
        elif w[0] == "rel":
            ui.write(e.EV_REL, e.REL_X, int(w[1]))
            ui.write(e.EV_REL, e.REL_Y, int(w[2]))
            ui.syn()
        print("ok", flush=True)
    except Exception as err:  # keep going; tell hand what broke
        print("error", err, flush=True)

ui.close()
