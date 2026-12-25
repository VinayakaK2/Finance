from __future__ import annotations

import re
import unicodedata

# Match ASCII control chars (C0/C1) except TAB (mapped to space). Preserve ZWJ/ZWNJ (U+200C/U+200D).
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ufeff]")
_MULTI_SPACE_RE = re.compile(r"[ \t\r\n]+")


def normalize_text(value: str | None) -> str | None:
    """Normalize text to Unicode NFC, strip BOM/control chars, preserve ZWJ/ZWNJ, collapse spaces."""
    if value is None:
        return None
    cleaned = _CONTROL_CHARS_RE.sub("", value)
    normalized = unicodedata.normalize("NFC", cleaned)
    collapsed = _MULTI_SPACE_RE.sub(" ", normalized).strip()
    return collapsed


def normalize_required_name(value: str, field_label: str = "Name", max_len: int = 120) -> str:
    """Normalize a required Kannada or display name and validate bounds."""
    if not isinstance(value, str):
        raise ValueError(f"{field_label} must be text.")
    if "\x00" in value:
        raise ValueError(f"{field_label} contains invalid characters.")
    cleaned = normalize_text(value) or ""
    if not cleaned:
        raise ValueError(f"{field_label} cannot be blank.")
    if len(cleaned) > max_len:
        raise ValueError(f"{field_label} must be at most {max_len} characters.")
    return cleaned


def normalize_optional_text(
    value: str | None, field_label: str = "Field", max_len: int = 120
) -> str | None:
    """Normalize optional text; blank strings become None."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_label} must be text.")
    if "\x00" in value:
        raise ValueError(f"{field_label} contains invalid characters.")
    cleaned = normalize_text(value)
    if not cleaned:
        return None
    if len(cleaned) > max_len:
        raise ValueError(f"{field_label} must be at most {max_len} characters.")
    return cleaned


def build_search_text(
    name_kn: str,
    extra_name: str | None = None,
    search_alias: str | None = None,
) -> str:
    """Build deterministic NFC-normalized lowercase search text across name fields."""
    parts = [normalize_text(name_kn) or ""]
    if extra_name:
        ext = normalize_text(extra_name)
        if ext:
            parts.append(ext)
    if search_alias:
        alias = normalize_text(search_alias)
        if alias:
            parts.append(alias)
    return " ".join(parts).lower()


def normalize_search_query(q: str | None) -> str:
    """Normalize inbound search query consistently with stored search_text."""
    if not q:
        return ""
    cleaned = normalize_text(q) or ""
    return cleaned.lower()


def escape_like(value: str) -> str:
    """Escape LIKE/ILIKE wildcard characters using backslash."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
