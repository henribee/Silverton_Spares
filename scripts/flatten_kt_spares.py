#!/usr/bin/env python3
"""Flatten a KT spares workbook into one row per factory part number.

The first sheet keeps several factory numbers for one part. Columns A and B
both hold part numbers. A merged cell repeats one number down the rows that
belong to the part in column C. A single cell can also list several numbers,
separated by commas. Each of those numbers becomes its own row and keeps the
part name, letter, and description from that column C group.
"""

import csv
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
INBOX = ROOT / "data" / "inbox"
OUT = ROOT / "data" / "out"
PREFIX = "KT Spares"
LETTER = re.compile(r"^[A-Z][0-9]?$")
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
# Part name in the KT sheet -> category_code already in the catalog.
CATEGORY_BY_NAME = {
    "back cover": "COVR",
    "fabric back panel": "COVR",
    "hardware kit": "HDWR",
    "buckle": "HDWR",
    "bracket": "BRKT",
    "connector": "BRKT",
    "side leg": "LEG",
    "support leg": "LEG",
    "leg": "LEG",
    "center rail": "RAIL",
    "cross brace": "RAIL",
    "end rail": "RAIL",
    "foot": "FOOT",
    "gas spring": "GSLF",
    "frame support": "SUPP",
    "mattress retainer": "SUPP",
    "left lift mechanism": "LIFT",
    "right lift mechanism": "LIFT",
    "strap": "STRP",
}


def category_code(name):
    key = " ".join(name.lower().split())
    if key in CATEGORY_BY_NAME:
        return CATEGORY_BY_NAME[key]
    if key.startswith("bracket"):
        return "BRKT"
    return ""


FIELDS = [
    "manufacturer_part_number",
    "name",
    "assembly_letter",
    "description",
    "category_code",
    "color_code",
    "size_code",
    "uom",
    "status",
    "notes",
]


def column_letters(ref):
    return "".join(char for char in ref if char.isalpha())


def column_index(letters):
    number = 0
    for char in letters:
        number = number * 26 + ord(char) - 64
    return number


def index_to_column(number):
    letters = ""
    while number:
        number, remainder = divmod(number - 1, 26)
        letters = chr(65 + remainder) + letters
    return letters


def split_ref(ref):
    return column_letters(ref), int("".join(char for char in ref if char.isdigit()))


def shared_strings(book):
    if "xl/sharedStrings.xml" not in book.namelist():
        return []
    root = ET.fromstring(book.read("xl/sharedStrings.xml"))
    return [
        "".join(node.text or "" for node in item.findall(".//m:t", NS))
        for item in root.findall("m:si", NS)
    ]


def read_sheet(path):
    with zipfile.ZipFile(path) as book:
        strings = shared_strings(book)
        root = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
    cells = {}
    for row in root.findall("m:sheetData/m:row", NS):
        for cell in row.findall("m:c", NS):
            value_node = cell.find("m:v", NS)
            value = ""
            if value_node is not None and value_node.text:
                value = strings[int(value_node.text)] if cell.get("t") == "s" else value_node.text
            cells[cell.get("r")] = value.strip()
    merges = []
    for merge in root.findall("m:mergeCells/m:mergeCell", NS):
        start, end = merge.get("ref").split(":")
        merges.append((start, end))
    return cells, merges


def part_numbers(value):
    numbers = []
    for piece in re.split(r"[,，、]", value):
        number = piece.strip()
        if number and number.upper() != "MPN":
            numbers.append(number)
    return numbers


def first_value(cells, column, rows):
    for row in rows:
        value = cells.get(f"{column}{row}", "").strip()
        if value:
            return " ".join(value.split())
    return ""


def groups(cells, merges):
    """Rows that share one merged column C cell are one part."""
    anchor_of = {}
    for start, end in merges:
        start_col, start_row = split_ref(start)
        end_col, end_row = split_ref(end)
        if not (column_index(start_col) <= column_index("C") <= column_index(end_col)):
            continue
        for row in range(start_row, end_row + 1):
            anchor_of[row] = start_row
    covered = set(anchor_of)
    for ref, value in cells.items():
        column, row = split_ref(ref)
        if column == "C" and value and row not in covered and value != "Part Name":
            anchor_of[row] = row
    grouped = {}
    for row, anchor in anchor_of.items():
        grouped.setdefault(anchor, []).append(row)
    return grouped


def numbers_in_group(cells, merges, rows):
    """Part numbers whose own cell starts inside this column C group."""
    origin = {}
    for start, end in merges:
        start_col, start_row = split_ref(start)
        end_col, end_row = split_ref(end)
        for index in range(column_index(start_col), column_index(end_col) + 1):
            column = index_to_column(index)
            if column not in {"A", "B"}:
                continue
            for row in range(start_row, end_row + 1):
                origin[(column, row)] = start_row
    found = []
    seen = set()
    row_set = set(rows)
    for row in rows:
        for column in ("A", "B"):
            if origin.get((column, row), row) != row or origin.get((column, row), row) not in row_set:
                continue
            for number in part_numbers(cells.get(f"{column}{row}", "")):
                if number not in seen:
                    seen.add(number)
                    found.append(number)
    return found


def description_letters(description):
    """Standalone assembly-letter tokens in a description, such as H or N1."""
    found = []
    for token in (description or "").split():
        token = token.strip(".,'").upper()
        if LETTER.fullmatch(token) and token not in found:
            found.append(token)
    return found


def letter_note(assembly_letter, description):
    letter = (assembly_letter or "").strip().upper()
    if not letter:
        return ""
    found = description_letters(description)
    if not found or found == [letter]:
        return ""
    shown = ", ".join(found)
    return f"assembly letter {letter} does not match description letter {shown}"


def flatten(path):
    cells, merges = read_sheet(path)
    records = []
    for anchor, rows in sorted(groups(cells, merges).items()):
        rows = sorted(rows)
        name = first_value(cells, "C", rows)
        if not name or name == "Part Name":
            continue
        shared = {
            "name": name,
            "assembly_letter": first_value(cells, "D", rows),
            "description": first_value(cells, "G", rows),
            "category_code": category_code(name),
            "color_code": "",
            "size_code": "",
            "uom": "",
            "status": "",
            "notes": "",
        }
        for number in numbers_in_group(cells, merges, rows):
            records.append({"manufacturer_part_number": number, **shared, "source_rows": f"{rows[0]}-{rows[-1]}"})
    reviews = []
    seen = {}
    for record in records:
        number = record["manufacturer_part_number"]
        if number in seen:
            reviews.append({**record, "note": f"also listed with {seen[number]}"})
        else:
            seen[number] = record["name"]
    checked = set()
    for record in records:
        if record["source_rows"] in checked:
            continue
        checked.add(record["source_rows"])
        note = letter_note(record["assembly_letter"], record["description"])
        if note:
            reviews.append({**record, "note": note})
    return records, reviews


def write_csv(path, rows, fields):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def main():
    sources = [Path(arg) for arg in sys.argv[1:]] or sorted(INBOX.glob(f"{PREFIX}*.xlsx"))
    if not sources:
        raise SystemExit(f"no workbook starting with {PREFIX!r} in {INBOX}")
    for source in sources:
        records, reviews = flatten(source)
        out = OUT / f"{source.stem}.parts.csv"
        review = OUT / f"{source.stem}.parts-review.csv"
        write_csv(out, records, FIELDS)
        write_csv(review, reviews, FIELDS + ["note"])
        letter_notes = sum(1 for row in reviews if str(row.get("note", "")).startswith("assembly letter"))
        print(f"{source.name}: {len(records)} part rows, {len(reviews) - letter_notes} numbers used for more than one part, {letter_notes} letter mismatches")
        print(f"  {out}")


if __name__ == "__main__":
    main()
