#!/usr/bin/env python3
"""Flatten a Wayfair-style Supplier Catalog Listing into product rows.

Reads every workbook in data/inbox whose name starts with
"Supplier Catalog Listing" and writes data/out/<stem>.products.csv
with columns code, name, family_name, color, size, material.

Column A is the product code. Column B is ignored. Column C is the
product name. Column D is ignored. From column E, attributes arrive as
category/value pairs and are not in a fixed order. A color value sometimes
has the material appended ("Ivory Canvas Chenille"). A code ending in A, B,
or -1/-2 is a second carton of the unsuffixed code when that code is also
in the file, and those rows are skipped.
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
PREFIX = "Supplier Catalog Listing"

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
PAIRS = (("E", "F"), ("G", "H"), ("I", "J"))
# Longer phrases first so "canvas chenille" wins over "chenille".
MATERIALS = (
    "canvas chenille",
    "faux leather",
    "textured velvet",
    "textured canvas",
    "microsuede",
    "corduroy",
    "chenille",
    "boucle",
    "velvet",
    "canvas",
    "linen",
)
# First word of the product name is the family, except these.
NOT_A_FAMILY = {
    "upholstered",
    "velvet",
    "tall",
    "metal",
    "polyester",
    "adjustable",
    "boucle",
    "piece",
    "chenille",
    "canvas",
    "linen",
}
LEADING = {"wf"}


def column_letters(ref):
    return "".join(char for char in ref if char.isalpha())


def shared_strings(book):
    if "xl/sharedStrings.xml" not in book.namelist():
        return []
    root = ET.fromstring(book.read("xl/sharedStrings.xml"))
    values = []
    for item in root.findall("m:si", NS):
        values.append("".join(node.text or "" for node in item.findall(".//m:t", NS)))
    return values


def sheet_rows(path):
    with zipfile.ZipFile(path) as book:
        strings = shared_strings(book)
        root = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
    rows = []
    for row in root.findall("m:sheetData/m:row", NS):
        data = {}
        for cell in row.findall("m:c", NS):
            value_node = cell.find("m:v", NS)
            value = ""
            if value_node is not None and value_node.text:
                value = strings[int(value_node.text)] if cell.get("t") == "s" else value_node.text
            data[column_letters(cell.get("r"))] = value.strip()
        rows.append(data)
    if not rows:
        return []
    return rows[1:]


def split_color(value):
    text = value.strip()
    lowered = text.lower()
    for material in MATERIALS:
        if not lowered.endswith(material) or len(lowered) == len(material):
            continue
        cut = len(text) - len(material)
        if text[cut - 1] in " -":
            color = text[:cut].strip(" -")
            if color:
                return color, text[cut:].strip()
    return text, ""


def family_name(product_name):
    words = product_name.replace(",", " ").split()
    if words and words[0].lower() in LEADING:
        words = words[1:]
    if not words:
        return ""
    first = words[0]
    if first[:1].isdigit() or first.lower() in NOT_A_FAMILY:
        return ""
    return first


def attributes(row):
    color = size = material = ""
    for category_col, value_col in PAIRS:
        category = row.get(category_col, "").lower()
        value = row.get(value_col, "").strip()
        if not category or not value:
            continue
        if "color" in category or "fabric" in category:
            found_color, found_material = split_color(value)
            if "fabric" in category and not found_material:
                material = material or value
            else:
                color = color or found_color
                material = material or found_material
        elif "size" in category:
            size = size or value
    return color, size, material


def carton_base(code, codes):
    """A trailing A, B, or -number is another carton of the same product when the plain code is also present."""
    letter = re.fullmatch(r"(.+)([AB])", code)
    if letter and letter.group(1) in codes:
        return letter.group(1)
    numbered = re.fullmatch(r"(.+)-\d+", code)
    if numbered and numbered.group(1) in codes:
        return numbered.group(1)
    return ""


def flatten(path):
    source_rows = []
    for row in sheet_rows(path):
        code = row.get("A", "").strip()
        if code:
            source_rows.append((code, row))
    codes = {code for code, _row in source_rows}
    products = []
    notes = []
    seen = set()
    carton_family = {}
    for code, row in source_rows:
        name = row.get("C", "").strip()
        family = family_name(name)
        color, size, material = attributes(row)
        record = {
            "code": code,
            "name": name,
            "family_name": family,
            "color": color,
            "size": size,
            "material": material,
        }
        base = carton_base(code, codes)
        if base:
            if family and base not in carton_family:
                carton_family[base] = (family, code)
            notes.append({**record, "note": f"carton of {base}, skipped"})
            continue
        if code in seen:
            notes.append({**record, "note": "duplicate code, skipped"})
            continue
        seen.add(code)
        products.append(record)
    for record in products:
        borrowed = carton_family.get(record["code"])
        if record["family_name"] or not borrowed:
            continue
        family, source = borrowed
        record["family_name"] = family
        notes.append({**record, "note": f"family name taken from {source}"})
    return products, notes


def write_csv(path, rows, fields):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def main():
    sources = [Path(arg) for arg in sys.argv[1:]]
    if not sources:
        sources = sorted(INBOX.glob(f"{PREFIX}*.xlsx"))
    if not sources:
        raise SystemExit(f"no workbook starting with {PREFIX!r} in {INBOX}")
    fields = ["code", "name", "family_name", "color", "size", "material"]
    for source in sources:
        products, notes = flatten(source)
        out = OUT / f"{source.stem}.products.csv"
        review = OUT / f"{source.stem}.review.csv"
        write_csv(out, products, fields)
        write_csv(review, notes, fields + ["note"])
        blank = sum(1 for row in products if not row["family_name"])
        cartons = sum(1 for row in notes if row["note"].startswith("carton"))
        borrowed = sum(1 for row in notes if row["note"].startswith("family name taken"))
        copies = len(notes) - cartons - borrowed
        print(
            f"{source.name}: {len(products)} products, {blank} with no family name, "
            f"{borrowed} family names taken from a carton row, "
            f"{cartons} carton rows skipped, {copies} duplicate rows skipped"
        )
        print(f"  {out}")


if __name__ == "__main__":
    main()
