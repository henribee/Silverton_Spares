#!/usr/bin/env python3
"""Load supabase/seed CSVs and write import_key_map.csv.

Runs against the linked Supabase project. Refuses to run when parts
already exist, so a second run cannot mint a second SKU for the same row.
"""

import csv
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEED = ROOT / "supabase" / "seed"
MAP_PATH = SEED / "import_key_map.csv"


def rows(name):
    path = SEED / name
    with path.open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            if any((value or "").strip() for value in row.values()):
                yield {key: (value or "").strip() for key, value in row.items()}


def q(value):
    if value is None or value == "":
        return "null"
    return "'" + value.replace("'", "''") + "'"


def boolean(value):
    if value.lower() in {"true", "t", "1", "yes"}:
        return "true"
    if value.lower() in {"false", "f", "0", "no"}:
        return "false"
    raise SystemExit(f"expected true or false, got {value!r}")


def values(records, columns, casts=None):
    casts = casts or {}
    lines = []
    for record in records:
        cells = []
        for column in columns:
            cell = q(record.get(column, ""))
            if column in casts and cell != "null":
                cell = f"{cell}::{casts[column]}"
            cells.append(cell)
        lines.append("(" + ", ".join(cells) + ")")
    return ",\n    ".join(lines)


def sql():
    categories = list(rows("categories.csv"))
    colors = list(rows("colors.csv"))
    sizes = list(rows("sizes.csv"))
    sources = list(rows("sources.csv"))
    locations = list(rows("locations.csv"))
    products = list(rows("products.csv"))
    parts = list(rows("parts.csv"))
    aliases = list(rows("part_aliases.csv"))
    fits = list(rows("part_fits_product.csv"))

    location_values = []
    for index, row in enumerate(locations):
        location_values.append(
            f"({index}, {q(row['code'])}, {q(row['name'])}, {q(row['parent_code'])}, "
            f"{q(row['location_type'])}, {q(row['barcode_value'])})"
        )

    return f"""
do $import$
declare
  r record;
  v_parent uuid;
  v_part uuid;
  v_sku text;
  v_category uuid;
  v_color uuid;
  v_size uuid;
  v_source uuid;
  v_product uuid;
begin
  if exists (select 1 from parts) then
    raise exception 'parts already exist; refusing to load the seed again';
  end if;
  if not exists (
    select 1 from profiles where id = '00000000-0000-0000-0000-000000000000'
  ) then
    raise exception 'system profile is missing';
  end if;

  drop table if exists seed_import_map;
  create table seed_import_map (
    import_key text primary key,
    silverton_sku text not null,
    part_name text not null
  );

  insert into categories (category_code, name, notes)
  values
    {values(categories, ['category_code', 'name', 'notes'])};

  insert into colors (color_code, name)
  values
    {values(colors, ['color_code', 'name'])};

  insert into sizes (size_code, name)
  values
    {values(sizes, ['size_code', 'name'])};

  insert into sources (name, kind, notes)
  values
    {values(sources, ['name', 'kind', 'notes'], {'kind': 'source_kind'})};

  create temp table seed_locations (
    ord int primary key,
    code text,
    name text,
    parent_code text,
    location_type text,
    barcode_value text
  );
  insert into seed_locations values
    {",".join(location_values)};

  for r in select * from seed_locations order by ord loop
    v_parent := null;
    if r.parent_code is not null then
      select id into v_parent from locations where code = r.parent_code;
      if v_parent is null then
        raise exception 'parent location % not found for %', r.parent_code, r.code;
      end if;
    end if;
    insert into locations (code, name, parent_id, location_type, barcode_value)
    values (r.code, r.name, v_parent, r.location_type, r.barcode_value);
  end loop;

  insert into products (code, name, family_name, color, size, material)
  values
    {values(products, ['code', 'name', 'family_name', 'color', 'size', 'material'])};

  create temp table seed_parts (
    import_key text,
    category_code text,
    color_code text,
    size_code text,
    name text,
    description text,
    uom text,
    reorder_point text,
    reorder_qty text,
    status text,
    notes text
  );
  insert into seed_parts values
    {values(parts, ['import_key', 'category_code', 'color_code', 'size_code', 'name', 'description', 'uom', 'reorder_point', 'reorder_qty', 'status', 'notes'])};

  for r in select * from seed_parts loop
    select id into v_category from categories where category_code = r.category_code;
    if v_category is null then
      raise exception 'unknown category % for part %', r.category_code, r.import_key;
    end if;
    select id into v_color from colors where color_code = r.color_code;
    if v_color is null then
      raise exception 'unknown color % for part %', r.color_code, r.import_key;
    end if;
    v_size := null;
    if r.size_code is not null then
      select id into v_size from sizes where size_code = r.size_code;
      if v_size is null then
        raise exception 'unknown size % for part %', r.size_code, r.import_key;
      end if;
    end if;
    insert into parts (
      category_id, color_id, size_id, name, description, uom,
      reorder_point, reorder_qty, status, notes
    )
    values (
      v_category, v_color, v_size, r.name, r.description,
      coalesce(r.uom, 'each'),
      nullif(r.reorder_point, '')::numeric,
      nullif(r.reorder_qty, '')::numeric,
      r.status::part_status,
      r.notes
    )
    returning id, silverton_sku into v_part, v_sku;
    insert into seed_import_map (import_key, silverton_sku, part_name)
    values (r.import_key, v_sku, r.name);
  end loop;

  create temp table seed_aliases (
    import_key text,
    alias_number text,
    alias_type text,
    source_name text,
    verified text,
    notes text
  );
  insert into seed_aliases values
    {values(aliases, ['import_key', 'alias_number', 'alias_type', 'source_name', 'verified', 'notes'])};

  for r in select * from seed_aliases loop
    v_part := null;
    select p.id into v_part
    from seed_import_map m
    join parts p on p.silverton_sku = m.silverton_sku
    where m.import_key = r.import_key;
    if v_part is null then
      raise exception 'alias import_key % does not match a part', r.import_key;
    end if;
    select id into v_source from sources where name = r.source_name;
    if v_source is null then
      raise exception 'unknown source % for alias %', r.source_name, r.alias_number;
    end if;
    insert into part_aliases (part_id, alias_number, alias_type, source_id, verified, notes)
    values (
      v_part, r.alias_number, r.alias_type::alias_type, v_source,
      r.verified::boolean, r.notes
    );
  end loop;

  create temp table seed_fits (
    import_key text,
    product_code text,
    assembly_letter text,
    notes text
  );
  insert into seed_fits values
    {values(fits, ['import_key', 'product_code', 'assembly_letter', 'notes'])};

  for r in select * from seed_fits loop
    v_part := null;
    select p.id into v_part
    from seed_import_map m
    join parts p on p.silverton_sku = m.silverton_sku
    where m.import_key = r.import_key;
    if v_part is null then
      raise exception 'fitment import_key % does not match a part', r.import_key;
    end if;
    select id into v_product from products where code = r.product_code;
    if v_product is null then
      raise exception 'unknown product % for part %', r.product_code, r.import_key;
    end if;
    insert into part_fits_product (part_id, product_id, assembly_letter, notes)
    values (v_part, v_product, r.assembly_letter, r.notes);
  end loop;
end
$import$;

select import_key, silverton_sku, part_name
from seed_import_map
order by import_key;

commit;
"""


def run_query(sql_text):
    sql_path = ROOT / "scripts" / ".import_seed.sql"
    sql_path.write_text(sql_text, encoding="utf-8")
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
    return output


def parse_rows(output):
    decoder = json.JSONDecoder()
    found = []
    index = 0
    while index < len(output):
        start = output.find("{", index)
        if start < 0:
            break
        try:
            payload, end = decoder.raw_decode(output, start)
        except json.JSONDecodeError:
            index = start + 1
            continue
        if isinstance(payload, dict) and "rows" in payload:
            found = payload["rows"]
        index = end
    if not found:
        sys.stderr.write(output)
        raise SystemExit("import finished but no mapping rows were returned")
    return found


def main():
    output = run_query(sql())
    try:
        mapped = parse_rows(output)
    except SystemExit:
        run_query("drop table if exists seed_import_map;")
        raise
    with MAP_PATH.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=["import_key", "silverton_sku", "part_name"])
        writer.writeheader()
        for row in mapped:
            writer.writerow(
                {
                    "import_key": row["import_key"],
                    "silverton_sku": row["silverton_sku"],
                    "part_name": row["part_name"],
                }
            )
    run_query("drop table if exists seed_import_map;")
    for row in mapped:
        print(f"{row['import_key']}\t{row['silverton_sku']}\t{row['part_name']}")
    print(f"wrote {MAP_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
