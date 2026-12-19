#!/usr/bin/env python3
"""Load a locations CSV. code is stored as the barcode value.

Missing zone parents such as SEA-D are created under the warehouse named
by the first segment. Rows already present are left unchanged.
"""

import csv
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT / "app" / "public" / "locations-upload-template.csv"


def q(value):
    if value is None or value.strip() == "":
        return "null"
    return "'" + value.replace("'", "''") + "'"


def read_rows(path):
    rows = []
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.reader(handle)
        next(reader)
        for raw in reader:
            cells = [cell.strip() for cell in raw[:5]]
            if not any(cells):
                continue
            code, name, parent, location_type, barcode = cells
            if barcode:
                code = barcode
            rows.append(
                {
                    "code": code,
                    "name": name,
                    "parent_code": parent,
                    "location_type": location_type,
                    "barcode_value": barcode or code,
                }
            )
    return rows


def zone_rows(rows):
    defined = {row["code"] for row in rows}
    needed = []
    seen = set()
    for row in rows:
        parent = row["parent_code"]
        if not parent or parent in defined or parent in seen:
            continue
        if parent in {"SEA", "BOS", "ELP", "GC"}:
            continue
        warehouse, _, zone = parent.partition("-")
        if not zone:
            continue
        seen.add(parent)
        needed.append(
            {
                "code": parent,
                "name": f"Zone {zone}",
                "parent_code": warehouse,
                "location_type": "zone",
                "barcode_value": parent,
            }
        )
    return needed


def sql(rows):
    values = ",\n".join(
        "("
        + ", ".join(
            q(row[column])
            for column in ("code", "name", "parent_code", "location_type", "barcode_value")
        )
        + ")"
        for row in rows
    )
    return f"""
begin;

create temp table incoming_locations (
  ord int generated always as identity,
  code text not null,
  name text,
  parent_code text,
  location_type text not null,
  barcode_value text not null
);

insert into incoming_locations (code, name, parent_code, location_type, barcode_value)
values
{values};

do $$
begin
  if exists (
    select 1 from incoming_locations
    where location_type not in ('warehouse', 'zone', 'shelf', 'bin', 'other')
  ) then
    raise exception 'unknown location_type';
  end if;
end $$;

insert into locations (code, name, parent_id, location_type, barcode_value)
select i.code, i.name, p.id, i.location_type, i.barcode_value
from incoming_locations i
left join locations p on p.code = i.parent_code
where i.location_type = 'zone'
  and (i.parent_code is null or p.id is not null)
  and not exists (select 1 from locations l where l.code = i.code or l.barcode_value = i.barcode_value)
order by i.ord;

insert into locations (code, name, parent_id, location_type, barcode_value)
select i.code, i.name, p.id, i.location_type, i.barcode_value
from incoming_locations i
join locations p on p.code = i.parent_code
where i.location_type <> 'zone'
  and not exists (select 1 from locations l where l.code = i.code or l.barcode_value = i.barcode_value)
order by i.ord;

do $$
begin
  if exists (
    select 1
    from incoming_locations i
    left join locations p on p.code = i.parent_code
    where i.parent_code is not null and p.id is null
  ) then
    raise exception 'a location parent is missing';
  end if;
end $$;

select
  (select count(*) from locations l
     where l.code in (select code from incoming_locations)
  ) as loaded_codes,
  (select count(*) from locations) as locations_total,
  (select count(*) from locations where location_type = 'bin') as bins,
  (select count(*) from locations where location_type = 'zone') as zones;

commit;
"""


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    rows = zone_rows(read_rows(path)) + read_rows(path)
    sql_path = ROOT / "scripts" / ".load_locations.sql"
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
