from __future__ import annotations

import csv
import io
import unicodedata
from collections.abc import Iterable, Sequence
from decimal import Decimal
from typing import Any

# Spreadsheet formula-injection trigger prefixes (OWASP / Excel / Sheets / LibreOffice)
_FORMULA_CHARS = ("=", "+", "-", "@", "|")
_DIRECT_CONTROL_PREFIXES = ("=", "+", "-", "@", "|", "\t", "\r", "\n", "\v", "\f")
UTF8_BOM = "\ufeff"


def _is_ignorable_leading(ch: str) -> bool:
    if ch in (" ", "\t", "\r", "\n", "\v", "\f", "\u00a0", "\ufeff"):
        return True
    return unicodedata.category(ch) in {"Zs", "Zl", "Zp", "Cc", "Cf"}


def sanitize_csv_cell(value: Any, *, is_numeric: bool = False) -> str:
    """Convert cell value to CSV string and neutralize formula-injection prefixes."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, Decimal):
        text = f"{value:.2f}"
        if is_numeric:
            return text
        return _neutralize_formula(text)
    text = str(value)
    if is_numeric:
        return text
    return _neutralize_formula(text)


def _neutralize_formula(text: str) -> str:
    if not text:
        return ""
    if text[0] in _DIRECT_CONTROL_PREFIXES:
        return "'" + text
    # Scan past any mix of ASCII/Unicode whitespace and invisible/control chars.
    idx = 0
    length = len(text)
    while idx < length and _is_ignorable_leading(text[idx]):
        idx += 1
    if idx < length and text[idx] in _FORMULA_CHARS:
        return "'" + text
    return text


def render_csv_bytes(
    headers: Sequence[str],
    rows: Iterable[Sequence[Any]],
    *,
    numeric_indices: set[int] | None = None,
) -> bytes:
    """Render RFC 4180 CSV bytes prefixed with UTF-8 BOM so Excel renders Kannada cleanly."""
    buf = io.StringIO()
    buf.write(UTF8_BOM)
    writer = csv.writer(buf, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    writer.writerow([sanitize_csv_cell(h) for h in headers])
    num_idx = numeric_indices or set()
    for row in rows:
        writer.writerow(
            [sanitize_csv_cell(cell, is_numeric=(i in num_idx)) for i, cell in enumerate(row)]
        )
    return buf.getvalue().encode("utf-8")


def iter_csv_chunks(
    headers: Sequence[str],
    rows: Iterable[Sequence[Any]],
    *,
    numeric_indices: set[int] | None = None,
    chunk_size: int = 500,
) -> Iterable[bytes]:
    """Stream RFC 4180 UTF-8 BOM CSV in bounded memory chunks."""
    num_idx = numeric_indices or set()
    buf = io.StringIO()
    buf.write(UTF8_BOM)
    writer = csv.writer(buf, quoting=csv.QUOTE_MINIMAL, lineterminator="\r\n")
    writer.writerow([sanitize_csv_cell(h) for h in headers])

    count = 0
    for row in rows:
        writer.writerow(
            [sanitize_csv_cell(cell, is_numeric=(i in num_idx)) for i, cell in enumerate(row)]
        )
        count += 1
        if count >= chunk_size:
            yield buf.getvalue().encode("utf-8")
            buf.seek(0)
            buf.truncate(0)
            count = 0
    remaining = buf.getvalue()
    if remaining:
        yield remaining.encode("utf-8")
