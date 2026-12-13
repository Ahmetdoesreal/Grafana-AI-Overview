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


def clean(data: bytes) -> str:
    text = data.decode("utf-8", "replace")
    # Cursor-forward moves stand in for spaces in the TUI; keep them as spaces.
    text = re.sub(r"\x1b\[(\d*)C", lambda m: " " * int(m.group(1) or 1), text)
    text = re.sub(r"\x1b\[[0-9;?]*[ -/]*[@-~]", "\n", text)
    text = re.sub(r"\x1b[\]P].*?(\x07|\x1b\\)", "", text)
    text = re.sub(r"\x1b.", "", text)
    return text


def read_screen(fd, output, pattern=None, timeout=25):
    """Append terminal output until the pattern appears or time runs out."""
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        ready, _, _ = select.select([fd], [], [], 0.2)
        if not ready:
            continue
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            return False
        if not chunk:
            return False
        output.extend(chunk)
        if pattern and re.search(pattern, clean(output)):
            return True
    return False


def read_usage(fd):
    prompt = bytearray()
    if not read_screen(fd, prompt, r"❯|shift\+tab"):
        print("HATA: Claude Code komut satırına ulaşamadı.", file=sys.stderr)
        return 2
    # First start shows a login or theme picker; a signed-out session says "Not logged in" under the prompt.
    if re.search(r"Select login method|Choose the text style|Not\s+logged\s+in", clean(prompt)):
        print("HATA: Claude Code'a giriş yapılmamış. `claude auth login` ile giriş yapın.", file=sys.stderr)
        return 3

    time.sleep(1.0)
    os.write(fd, b"/usage")
    time.sleep(1.0)
    os.write(fd, b"\r")
    usage = bytearray()
    if not read_screen(fd, usage, "Current week"):
        print("HATA: /usage ekranında kota görünmedi.", file=sys.stderr)
        return 4

    # Let the "Refreshing usage…" pass finish redrawing.
    read_screen(fd, usage, timeout=3)
    sys.stdout.write(clean(usage))
    return 0


def main():
    pid, fd = pty.fork()
    if pid == 0:
        cwd = sys.argv[1] if len(sys.argv) > 1 else os.getcwd()
        os.chdir(cwd)
        os.environ["TERM"] = "xterm-256color"
        os.execvp("claude", ["claude"])

    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))
        return read_usage(fd)
    finally:
        try:
            os.write(fd, b"\x1b")
        except OSError:
            pass
        os.kill(pid, signal.SIGTERM)


if __name__ == "__main__":
    sys.exit(main())
