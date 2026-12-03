#!/usr/bin/env python3
"""Convert the Markdown documents in docs/ to Excel (.xlsx) workbooks.

Usage:  python scripts/docs-to-xlsx.py            # all docs
        python scripts/docs-to-xlsx.py docs/rules.md

Each .md becomes a .xlsx beside it with two kinds of sheet:
  - "Sections": every heading with its paragraph text
  - one sheet per Markdown table, named after its heading (Excel's 31-character limit applies)

Requires openpyxl (pip install openpyxl).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter

HEAD = re.compile(r"^(#{1,6})\s+(.*)$")
ROW = re.compile(r"^\|(.+)\|\s*$")
BOLD = re.compile(r"\*\*(.+?)\*\*")
CODE = re.compile(r"`([^`]+)`")


def clean(text: str) -> str:
    """Strip inline Markdown, keeping the words."""
    text = BOLD.sub(r"\1", text)
    text = CODE.sub(r"\1", text)
    return text.strip()


def sheet_name(raw: str, taken: set[str]) -> str:
    name = re.sub(r"[\\/*?:\[\]]", " ", clean(raw)).strip() or "Sheet"
    name = name[:31]
    base, n = name, 2
    while name.lower() in taken:
        suffix = f" {n}"
        name = base[: 31 - len(suffix)] + suffix
        n += 1
    taken.add(name.lower())
    return name


def parse(path: Path):
    lines = path.read_text(encoding="utf-8").splitlines()
    sections: list[tuple[str, int, list[str]]] = []
    tables: list[tuple[str, list[str]]] = []
    heading, level, para = ("", 1, [])
    pending_table_heading = ""
    i = 0

    def flush() -> None:
        if heading:
            sections.append((heading, level, para[:]))

    while i < len(lines):
        line = lines[i]
        m = HEAD.match(line)
        if m:
            flush()
            heading, level, para = clean(m.group(2)), len(m.group(1)), []
            pending_table_heading = heading
            i += 1
            continue
        if ROW.match(line) and i + 1 < len(lines) and re.match(r"^\|[\s:|-]+\|\s*$", lines[i + 1]):
            header = [clean(c) for c in line.strip().strip("|").split("|")]
            rows: list[list[str]] = [header]
            i += 2
            while i < len(lines) and ROW.match(lines[i]):
                cells = [clean(c) for c in lines[i].strip().strip("|").split("|")]
                cells += [""] * (len(header) - len(cells))
                rows.append(cells[: len(header)])
                i += 1
            tables.append((pending_table_heading, rows))
            continue
        if line.strip().startswith("```"):
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                para.append(lines[i])
                i += 1
            i += 1
            continue
        if line.strip():
            para.append(clean(line.strip()))
        elif para:
            para.append("")
        i += 1
    flush()
    return sections, tables


def write(md: Path, xlsx: Path) -> None:
    sections, tables = parse(md)
    wb = Workbook()
    taken: set[str] = set()
    head = Font(bold=True)

    ws = wb.active
    ws.title = "Sections"
    taken.add("sections")
    ws.append(["Section", "Level", "Content"])
    for cell in ws[1]:
        cell.font = head
    for title, level, body in sections:
        text = " ".join(x for x in body if x).strip()
        ws.append([title, f"H{level}", text])
        ws.cell(row=ws.max_row, column=3).alignment = Alignment(wrap_text=True, vertical="top")
    for col, width in zip("ABC", (44, 8, 110)):
        ws.column_dimensions[col].width = width
    ws.freeze_panes = "A2"

    for title, rows in tables:
        tab = wb.create_sheet(sheet_name(title, taken))
        for row in rows:
            tab.append(row)
        for cell in tab[1]:
            cell.font = head
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        for r in tab.iter_rows(min_row=2):
            for cell in r:
                cell.alignment = Alignment(wrap_text=True, vertical="top")
        cols = max(len(r) for r in rows)
        for c in range(1, cols + 1):
            longest = max((len(str(r[c - 1])) if c <= len(r) else 0) for r in rows)
            tab.column_dimensions[get_column_letter(c)].width = min(max(18, longest + 2), 70)
        tab.freeze_panes = "A2"

    wb.save(xlsx)
    print(f"{md.name} -> {xlsx.name}: {len(sections)} sections, {len(tables)} tables")


def main() -> int:
    docs = Path("docs")
    default = ["design.md", "architecture.md", "prd.md", "rules.md"]
    targets = [Path(a) for a in sys.argv[1:]] or [docs / n for n in default]
    if not targets:
        print("no documents found", file=sys.stderr)
        return 1
    for md in targets:
        if md.suffix != ".md":
            continue
        write(md, md.with_suffix(".xlsx"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
