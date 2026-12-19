#!/usr/bin/env python3
"""Upsert a flattened product CSV into products, matched on code.

Blank names are skipped because products.name is required. An existing
code is updated. Audit columns are left to the database triggers.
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
    files = sorted(OUT.glob("*.products.csv"), key=lambda path: path.stat().st_mtime)
    if not files:
        raise SystemExit(f"no products csv in {OUT}")
    return files[-1]


def sql(rows):
    values = ",\n".join(
        "("
        + ", ".join(
            q(row[column])
            for column in ("code", "name", "family_name", "color", "size", "material")
        )
        + ")"
        for row in rows
    )
    return f"""
begin;
create temp table incoming_products (
  code text primary key,
  name text not null,
  family_name text,
  color text,
  size text,
  material text
);
insert into incoming_products (code, name, family_name, color, size, material)
values
{values};

select
  (select count(*) from incoming_products i join products p on p.code = i.code) as existing,
  (select count(*) from incoming_products) as incoming;

insert into products (code, name, family_name, color, size, material)
select code, name, family_name, color, size, material
from incoming_products
on conflict (code) do update set
  name = excluded.name,
  family_name = excluded.family_name,
  color = excluded.color,
  size = excluded.size,
  material = excluded.material;

select count(*) as products from products;
commit;
"""


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else latest_file()
    ready = []
    skipped = []
    with path.open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            if not row["code"].strip() or not row["name"].strip():
                skipped.append(row["code"].strip() or "(blank code)")
                continue
            ready.append(row)
    if not ready:
        raise SystemExit("nothing to load")
    sql_path = ROOT / "scripts" / ".load_products.sql"
    sql_path.write_text(sql(ready), encoding="utf-8")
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
    print(f"loaded {len(ready)} rows from {path.name}")
    if skipped:
        print("skipped, no product name: " + ", ".join(skipped))


if __name__ == "__main__":
    main()
