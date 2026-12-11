"""Open Claude Code in a pseudo-terminal, run /usage and print the screen text.

Claude Code has no non-interactive usage command, so this drives the TUI.
/usage is a local slash command: it sends no prompt to the model and uses no quota.
Usage: python3 claude_usage_pty.py [cwd]
"""
import fcntl
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time

COLS, ROWS = 120, 60
cwd = sys.argv[1] if len(sys.argv) > 1 else os.getcwd()

pid, fd = pty.fork()
if pid == 0:
    os.chdir(cwd)
    os.environ["TERM"] = "xterm-256color"
    os.execvp("claude", ["claude"])

fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))
raw = b""


def clean(data: bytes) -> str:
    text = data.decode("utf-8", "replace")
    # Cursor-forward moves stand in for spaces in the TUI; keep them as spaces.
    text = re.sub(r"\x1b\[(\d*)C", lambda m: " " * int(m.group(1) or 1), text)
    text = re.sub(r"\x1b\[[0-9;?]*[ -/]*[@-~]", "\n", text)
    text = re.sub(r"\x1b[\]P].*?(\x07|\x1b\\)", "", text)
    text = re.sub(r"\x1b.", "", text)
    return text


def pump(until, timeout):
    """Read output until `until(text)` is true or the timeout passes."""
    global raw
    end = time.time() + timeout
    while time.time() < end:
        ready, _, _ = select.select([fd], [], [], 0.2)
        if ready:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                return False
            if not chunk:
                return False
            raw += chunk
        if until(clean(raw)):
            return True
    return False


try:
    if not pump(lambda t: "❯" in t or "shift+tab" in t, 25):
        print("ERROR: Claude Code did not reach its prompt", file=sys.stderr)
        sys.exit(2)
    if re.search(r"Select login method|Choose the text style", clean(raw)):
        print("ERROR: Claude Code is not logged in", file=sys.stderr)
        sys.exit(3)
    time.sleep(1.0)
    os.write(fd, b"/usage")
    time.sleep(1.0)
    os.write(fd, b"\r")
    start = len(raw)
    if not pump(lambda t: "Current week" in clean(raw[start:]), 25):
        print("ERROR: /usage screen did not show quota", file=sys.stderr)
        sys.exit(4)
    # Let the "Refreshing usage…" pass finish redrawing.
    pump(lambda t: False, 3)
    sys.stdout.write(clean(raw[start:]))
finally:
    try:
        os.write(fd, b"\x1b")
    except OSError:
        pass
    os.kill(pid, signal.SIGTERM)
