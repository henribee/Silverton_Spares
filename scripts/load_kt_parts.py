#!/usr/bin/env python3
"""Load the KT parts CSV into parts and part_aliases.

Each silverton_sku is one physical part. Every factory number in the file
is saved as an unverified manufacturer alias of that part. The SKU in the
file is kept, so the generate-sku trigger is off for the part insert only.
"""

import csv
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "out"


def q(value):
    if value is None or value.strip() == "":
        return "null"
    return "'" + value.replace("'", "''") + "'"


def latest_file():
    files = sorted(OUT.glob("KT Spares*.parts.csv"), key=lambda path: path.stat().st_mtime)
    if not files:
        raise SystemExit(f"no KT parts csv in {OUT}")
    return files[-1]


def sql(rows):
    values = ",\n".join(
        "("
        + ", ".join(
            q(row[column])
            for column in (
                "manufacturer_part_number",
                "silverton_sku",
                "name",
                "assembly_letter",
                "description",
                "category_code",
                "color_code",
            )
        )
        + ")"
        for row in rows
    )
    return f"""
begin;

create temp table incoming_part_rows (
  manufacturer_part_number text not null,
  silverton_sku text not null,
  name text not null,
  assembly_letter text,
  description text,
  category_code text not null,
  color_code text not null
);

insert into incoming_part_rows (
  manufacturer_part_number, silverton_sku, name, assembly_letter,
  description, category_code, color_code
)
values
{values};

do $$
begin
  if exists (
    select 1
    from incoming_part_rows i
    left join categories c on c.category_code = i.category_code
    left join colors col on col.color_code = i.color_code
    where c.id is null or col.id is null
  ) then
    raise exception 'unknown category or color in the parts file';
  end if;

  if exists (
    select 1
    from incoming_part_rows i
    join part_aliases a
      on a.alias_normalized = normalize_part_number(i.manufacturer_part_number)
     and a.source_id is null
    join parts p on p.id = a.part_id
    where p.silverton_sku <> i.silverton_sku
  ) then
    raise exception 'a manufacturer number already belongs to a different part';
  end if;
end $$;

alter table parts disable trigger trg_parts_generate_sku;

insert into parts (
  silverton_sku, sku_suffix, category_id, color_id, name, description, assembly_letter
)
select distinct on (i.silverton_sku)
  i.silverton_sku,
  split_part(i.silverton_sku, '-', 3),
  c.id,
  col.id,
  i.name,
  i.description,
  i.assembly_letter
from incoming_part_rows i
join categories c on c.category_code = i.category_code
join colors col on col.color_code = i.color_code
where not exists (
  select 1 from parts p where p.silverton_sku = i.silverton_sku
)
order by i.silverton_sku;

alter table parts enable trigger trg_parts_generate_sku;

insert into part_aliases (part_id, alias_number, alias_type, verified)
select p.id, i.manufacturer_part_number, 'manufacturer', false
from incoming_part_rows i
join parts p on p.silverton_sku = i.silverton_sku
where not exists (
  select 1
  from part_aliases a
  where a.alias_normalized = normalize_part_number(i.manufacturer_part_number)
    and a.source_id is null
);

select
  (select count(*) from parts p
     where p.silverton_sku in (select distinct silverton_sku from incoming_part_rows)
  ) as loaded_parts,
  (select count(*) from part_aliases a
     where a.alias_number in (select manufacturer_part_number from incoming_part_rows)
  ) as loaded_aliases,
  (select count(*) from parts) as parts_total,
  (select count(*) from part_aliases) as aliases_total;

commit;
"""


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else latest_file()
    with path.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    if not rows:
        raise SystemExit("nothing to load")
    sql_path = ROOT / "scripts" / ".load_kt_parts.sql"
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
    print(f"loaded {path.name}")


if __name__ == "__main__":
    main()
