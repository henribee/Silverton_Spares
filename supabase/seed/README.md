# Seed data

Known data goes here as CSV (UTF-8, header row). Describe known messiness below so tools do not guess.

| File | Columns |
|---|---|
| `categories.csv` | category_code (1 to 8 letters), name, notes |
| `colors.csv` | color_code (1 to 8 letters or digits), name |
| `sizes.csv` | size_code (1 to 8 letters or digits), name |
| `sources.csv` | name, kind (manufacturer/supplier/oem/internal/other), notes |
| `locations.csv` | code, name, parent_code, location_type, barcode_value. `code` and `barcode_value` are the same full location, such as `SEA-A-001`. `name` is the short bin or zone text on the label, such as `A-001`. One receiving row per warehouse: `location_type` `other`, `name` `Receiving`, parent is the warehouse |
| `products.csv` | code, name, family_name, color, size, material. Color, size, and material are free text, not the part color or size codes. Not part of the current parts load. |
| `parts.csv` | import_key, category_code, color_code, size_code (optional), name, description, uom, reorder_point, reorder_qty, status, notes. This is the current import. |
| `part_aliases.csv` | import_key or silverton_sku (fill one), alias_number, alias_type, source_name, verified, notes. Leave empty. Aliases are entered by hand for now. |
| `part_fits_product.csv` | import_key or silverton_sku (fill one), product_code, assembly_letter (optional), notes. Leave empty. Fitment is entered by hand for now. |

## How rows refer to each other
The current load is parts, plus the lookup files (categories, colors, sizes, sources, locations). A part row needs an `import_key` only so the import can hand back `import_key` to the generated silverton_sku. It does not need a product or an alias.

Products, aliases, and fitment are added later on the part's screen. When a factory file can describe products and BOMs consistently, those three CSVs can be imported against the silverton_sku.

## Import order
categories, colors, sizes, sources, locations, products, parts, part_aliases, part_fits_product.

## Load
From the repo root, `python3 scripts/import_seed.py` loads these files into the linked Supabase project. It writes `import_key_map.csv` (`import_key`, generated `silverton_sku`, part name). The script stops if parts are already loaded, so a second run cannot mint another SKU for the same row.

## Known data quality issues
- (list duplicates, inconsistent formats, unknown sources here)
