"""Static sanity checks for the NEON SURVIVOR browser build.

No JS engine is available on this machine, so this script does the mechanical
checks that catch the most common hand-written mistakes:

  * balanced (), [] and {} in the JS sources (strings and comments ignored)
  * the web build's index.html -> style.css / game.js wiring
  * JS: every called function is defined, every G./view./Sound./COL./CFG. member
        that is read exists in the object literal or is assigned somewhere
  * the game state literals used in game.js are known
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent
ROOT = WEB.parent

FAILS: list[str] = []
NOTES: list[str] = []


def strip_code(text: str, language: str) -> str:
    """Blank out comments and string/char literals, keeping newlines."""
    out: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ""

        if ch == "/" and nxt == "/":
            j = text.find("\n", i)
            if j == -1:
                j = n
            out.append(" " * (j - i))
            i = j
            continue

        if ch == "/" and nxt == "*":
            j = text.find("*/", i + 2)
            if j == -1:
                j = n
                out.append(" " * (j - i))
                i = j
                continue
            chunk = text[i : j + 2]
            out.append("".join("\n" if c == "\n" else " " for c in chunk))
            i = j + 2
            continue

        if ch in ("'", '"'):
            quote = ch
            j = i + 1
            while j < n:
                if text[j] == "\\":
                    j += 2
                    continue
                if text[j] == quote:
                    j += 1
                    break
                if text[j] == "\n" and quote != "`":
                    break
                j += 1
            chunk = text[i:j]
            out.append("".join("\n" if c == "\n" else " " for c in chunk))
            i = j
            continue

        if ch == "`" and language == "js":
            j = i + 1
            while j < n:
                if text[j] == "\\":
                    j += 2
                    continue
                if text[j] == "`":
                    j += 1
                    break
                if text[j] == "$" and j + 1 < n and text[j + 1] == "{":
                    depth = 1
                    k = j + 2
                    start = k
                    while k < n and depth > 0:
                        if text[k] == "{":
                            depth += 1
                        elif text[k] == "}":
                            depth -= 1
                        k += 1
                    out.append(" " * (start - j))
                    out.append(text[start:k])
                    j = k
                    continue
                j += 1
            out.append(" " * (j - i))
            i = j
            continue

        out.append(ch)
        i += 1

    return "".join(out)


def check_brackets(name: str, text: str, language: str) -> None:
    code = strip_code(text, language)
    stack: list[tuple[str, int]] = []
    pairs = {")": "(", "]": "[", "}": "{"}
    line = 1
    for ch in code:
        if ch == "\n":
            line += 1
        elif ch in "([{":
            stack.append((ch, line))
        elif ch in ")]}":
            if not stack:
                FAILS.append(f"{name}:{line}: unmatched closing '{ch}'")
                return
            open_ch, open_line = stack.pop()
            if open_ch != pairs[ch]:
                FAILS.append(
                    f"{name}:{line}: '{ch}' closes '{open_ch}' opened on line {open_line}"
                )
                return
    if stack:
        ch, open_line = stack[-1]
        FAILS.append(f"{name}: '{ch}' opened on line {open_line} is never closed")


def check_web_layout() -> str | None:
    html = (WEB / "index.html").read_text(encoding="utf-8")

    script = re.search(r'<script\s+src="([^"]+)"\s*>\s*</script>', html)
    if not script:
        FAILS.append("index.html: no external <script src=...> found")
        return None
    if not (WEB / script.group(1)).exists():
        FAILS.append(f"index.html: script target {script.group(1)} does not exist")

    css = re.search(r'<link[^>]+href="([^"]+\.css)"', html)
    if not css:
        FAILS.append("index.html: no external stylesheet link")
    elif not (WEB / css.group(1)).exists():
        FAILS.append(f"index.html: stylesheet {css.group(1)} does not exist")

    if "id=\"game\"" not in html:
        FAILS.append("index.html: canvas#game is missing")
    if "id=\"selftest\"" not in html:
        FAILS.append("index.html: #selftest container is missing")

    game = WEB / script.group(1)
    return game.read_text(encoding="utf-8") if game.exists() else None


def check_js(js: str) -> None:
    check_brackets("game.js", js, "js")
    stripped = strip_code(js, "js")

    defined = set(re.findall(r"function\s+([A-Za-z_$][\w$]*)", stripped))
    defined |= set(re.findall(r"(?:const|let|var)\s+([A-Za-z_$][\w$]*)", stripped))
    defined |= set(re.findall(r"([A-Za-z_$][\w$]*)\s*=\s*function", stripped))

    builtins = {
        "if", "for", "while", "switch", "catch", "return", "typeof", "String",
        "Number", "Boolean", "Math", "JSON", "Object", "Array", "Map", "Set",
        "parseInt", "parseFloat", "isNaN", "isFinite", "requestAnimationFrame",
        "addEventListener", "setTimeout", "clearTimeout", "console", "Date",
        "location", "document", "window", "performance", "self", "alert",
        "function", "BroadcastChannel", "AudioContext", "WebSocket",
    }

    calls = set(re.findall(r"(?<![\w.$])([A-Za-z_$][\w$]*)\s*\(", stripped))
    unknown = sorted(calls - defined - builtins)
    if unknown:
        FAILS.append("game.js: calls to names that are never defined: " + ", ".join(unknown))

    def literal_keys(name: str) -> set[str]:
        block = re.search(r"const " + name + r" = \{(.*?)\n  \};", js, re.S)
        if not block:
            FAILS.append(f"game.js: cannot find `const {name} = {{...}}`")
            return set()
        return set(re.findall(r"(?m)^\s*([A-Za-z_$][\w$]*)\s*:", block.group(1)))

    for name in ("G", "view", "Sound", "COL", "CFG"):
        keys = literal_keys(name)
        # (?<![\w$]) so that "CFG.arena" is not mistaken for "G.arena"
        prefix = r"(?<![\w$])" + name + r"\."
        assigned = set(re.findall(prefix + r"([A-Za-z_$][\w$]*)\s*=(?!=)", js))
        assigned |= set(re.findall(prefix + r"([A-Za-z_$][\w$]*)\s*\+=", js))
        used = set(re.findall(prefix + r"([A-Za-z_$][\w$]*)", stripped))
        missing = sorted(used - keys - assigned)
        if missing:
            FAILS.append(f"game.js: {name}.{{...}} has no such member(s): " + ", ".join(missing))

    # 状态机里用到的字符串必须都是合法状态
    states = {"menu", "playing", "paused", "dead"}
    for value in set(re.findall(r"G\.state\s*===\s*\"([a-z]+)\"", stripped)):
        if value not in states:
            FAILS.append(f"game.js: unknown state literal '{value}'")

    for value in set(re.findall(r"G\.state\s*=\s*\"([a-z]+)\"", stripped)):
        if value not in states:
            FAILS.append(f"game.js: assigning unknown state '{value}'")


def main() -> int:
    js = check_web_layout()
    if js:
        check_js(js)

    print("FAILURES:", len(FAILS))
    for item in FAILS:
        print("  !", item)
    print("NOTES:", len(NOTES))
    for item in NOTES:
        print("  -", item)
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
