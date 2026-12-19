#!/usr/bin/env python3
"""Load a GigaCloud inventory spreadsheet into parts, aliases, and stock.

The factory MPN is matched to an existing alias. That part keeps its
Silverton SKU, and the GigaCloud item code is added as an unverified
supplier alias. A row with no match becomes one new part named from
column F. The file has no category or color, so those parts use category
HOLD and color NON. That identity is locked until the part is retired.

In-stock quantity is received once into GC-RECV. Zero creates no movement.
The same report can be loaded again without doubling stock.
"""

import subprocess
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT / "data" / "inbox" / "GIGA spare part inventory report 12-13-2026.xlsx"
REPORT = "2026-12-13"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def q(value):
    return "'" + value.replace("'", "''") + "'"


def column_letters(ref):
    return "".join(char for char in ref if char.isalpha())


def sheet_rows(path):
    with zipfile.ZipFile(path) as book:
        strings = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = ET.fromstring(book.read("xl/sharedStrings.xml"))
            for item in shared.findall("m:si", NS):
                strings.append("".join(node.text or "" for node in item.findall(".//m:t", NS)))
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
    return rows


def inventory_rows(path):
    rows = []
    for raw in sheet_rows(path)[1:]:
        item = raw.get("A", "").strip()
        mpn = raw.get("B", "").strip()
        name = raw.get("F", "").strip()
        kind = raw.get("G", "").strip()
        if not item or not mpn or not name:
            raise SystemExit(f"row is missing item code, MPN, or name: {raw}")
        qty = raw.get("K", "").strip()
        if not qty:
            raise SystemExit(f"row {item} has no in-stock quantity")
        rows.append({"item_code": item, "mpn": mpn, "name": name, "kind": kind, "qty": qty})
    if len({row["item_code"] for row in rows}) != len(rows):
        raise SystemExit("item codes are not unique")
    if len({row["mpn"] for row in rows}) != len(rows):
        raise SystemExit("factory MPNs are not unique")
    return rows


def sql(rows):
    values = ",\n".join(
        f"({q(row['item_code'])}, {q(row['mpn'])}, {q(row['name'])}, {q(row['kind'])}, {row['qty']})"
        for row in rows
    )
    return f"""
begin;

insert into categories (category_code, name, notes)
select 'HOLD', 'Unclassified',
       'Parts whose category is not known yet. The SKU is locked; retire the part when a real category is known.'
where not exists (select 1 from categories where category_code = 'HOLD');

insert into sources (name, kind, notes)
select 'GigaCloud', 'supplier',
       'Third-party warehouse. Their item code is the supplier alias.'
where not exists (select 1 from sources where name = 'GigaCloud');

create temp table incoming_giga (
  item_code text not null,
  mpn text not null,
  name text not null,
  product_type text,
  qty numeric not null
);

insert into incoming_giga (item_code, mpn, name, product_type, qty)
values
{values};

do $$
declare
  r record;
  v_source uuid;
  v_location uuid;
  v_category uuid;
  v_color uuid;
  v_part uuid;
  v_matches integer;
begin
  select id into v_source from sources where name = 'GigaCloud';
  select id into v_location from locations where code = 'GC-RECV';
  select id into v_category from categories where category_code = 'HOLD';
  select id into v_color from colors where color_code = 'NON';
  if v_source is null or v_location is null or v_category is null or v_color is null then
    raise exception 'GigaCloud source, GC-RECV, HOLD, or NON is missing';
  end if;

  if exists (
    select 1
    from incoming_giga i
    join part_aliases a on a.alias_normalized = normalize_part_number(i.mpn)
    group by i.mpn
    having count(distinct a.part_id) > 1
  ) then
    raise exception 'a GigaCloud factory number matches more than one part';
  end if;

  for r in select * from incoming_giga loop
    select count(distinct a.part_id) into v_matches
    from part_aliases a
    where a.alias_normalized = normalize_part_number(r.mpn);

    if v_matches = 0 then
      insert into parts (category_id, color_id, name, notes)
      values (
        v_category,
        v_color,
        r.name,
        'GigaCloud inventory {REPORT}. Product type: ' || coalesce(r.product_type, '')
          || '. Category and color are unknown.'
      )
      returning id into v_part;

      insert into part_aliases (part_id, alias_number, alias_type, verified)
      values (v_part, r.mpn, 'manufacturer', false);
    else
      select distinct a.part_id into v_part
      from part_aliases a
      where a.alias_normalized = normalize_part_number(r.mpn);
    end if;

    if exists (
      select 1
      from part_aliases a
      where a.alias_normalized = normalize_part_number(r.item_code)
        and a.source_id = v_source
        and a.part_id <> v_part
    ) then
      raise exception 'GigaCloud item code % already belongs to another part', r.item_code;
    end if;

    insert into part_aliases (part_id, alias_number, alias_type, source_id, verified)
    select v_part, r.item_code, 'supplier', v_source, false
    where not exists (
      select 1
      from part_aliases a
      where a.alias_normalized = normalize_part_number(r.item_code)
        and a.source_id = v_source
    );

    if r.qty > 0 then
      perform apply_movement(
        v_part,
        null,
        v_location,
        r.qty,
        'receive',
        'giga-{REPORT}:' || r.item_code,
        'GigaCloud inventory {REPORT}'
      );
    end if;
  end loop;
end $$;

commit;

select
  (select count(*) from parts p join categories c on c.id = p.category_id where c.category_code = 'HOLD') as hold_parts,
  (select count(*) from part_aliases a join sources s on s.id = a.source_id where s.name = 'GigaCloud') as giga_aliases,
  (select count(*) from stock s join locations l on l.id = s.location_id where l.code = 'GC-RECV') as giga_stock_rows,
  (select coalesce(sum(s.qty), 0) from stock s join locations l on l.id = s.location_id where l.code = 'GC-RECV') as giga_qty;
"""


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    rows = inventory_rows(path)
    sql_path = ROOT / "scripts" / ".load_giga_inventory.sql"
    sql_path.write_text(sql(rows), encoding="utf-8")
    try:
        completed = subprocess.run(
            [
                "npx",
                "--no-install",
                "supabase",
                "db",
                "query",
                "--remote",
                "--yes",
                "--file",
                str(sql_path),
            ],
            cwd=ROOT,
            text=True,
            capture_output=True,
        )
    finally:
        sql_path.unlink(missing_ok=True)
    output = (completed.stdout or "") + (completed.stderr or "")
    if completed.returncode != 0:
        sys.stderr.write(output)
        raise SystemExit(completed.returncode)
    print(output)
    print(f"loaded {path.name} ({len(rows)} rows)")


if __name__ == "__main__":
    main()
