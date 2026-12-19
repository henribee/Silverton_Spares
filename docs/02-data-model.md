# Data model

The SQL in `supabase/migrations/` is authoritative. This doc explains intent.

| Table | Purpose |
|---|---|
| `profiles` | One per user: unique username (from email), active flag. Includes a `system` profile |
| `categories` | `category_code`, 1 to 8 letters (first segment of the SKU) |
| `colors` | `color_code`, 1 to 8 letters or digits (second segment). Includes a no-color entry |
| `sizes` | `size_code`, optional third segment, 1 to 8 letters or digits |
| `sources` | Factories, suppliers, OEMs: where an outside number comes from |
| `parts` | One row per physical part. `silverton_sku` is the identity. `assembly_letter` is the factory letter for that part, optional, 1 or 2 letters or digits |
| `part_aliases` | Every outside number mapped to a part. Unique on (normalized number, source) |
| `supplier_parts` | Buying terms per part per supplier. Auto-creates an alias |
| `products` | Furniture products. Each variant is its own record. `family_name`, `color`, `size`, and `material` are free text and are not the part color or size codes |
| `part_fits_product` | Which products a part fits, plus the optional `assembly_letter` |
| `locations` | Storage locations, hierarchical, with scannable value. Each warehouse has one receiving location (`location_type` `other`) for stock with no permanent bin |
| `stock` | Current qty per (part, location). Written only by `apply_movement()` |
| `movements` | Immutable ledger of every stock change |

## silverton_sku
`CATEGORY-COLOR[-SIZE]-SUFFIX`, built by a trigger on insert: `HNG-BLK-M-7K4P`, or `HNG-BLK-7K4P` with no size.
- Suffix: 4 random characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 characters, about 923,000 combinations), unique across all parts, retried on collision.
- Category, color, size, and SKU are locked after creation. Fix mistakes by retiring the part and creating a new one.
- Codes are uppercased automatically. Constraints: category 1 to 8 letters; color and size 1 to 8 letters or digits.

## Fitment states (`part_fits_product`)
| State | Meaning |
|---|---|
| no row | fit unknown |
| row, `assembly_letter` null | fits, letter not yet known |
| row with letter | known fit and letter |

The letter on `part_fits_product` (1 or 2 letters/digits, stored uppercase) is unique within a product, and may repeat across products. `parts.assembly_letter` is the factory letter for the part itself and may be null. The two letters are stored separately. Products never inherit from each other; `copy_product_fitment(from, to)` is a one-time copy onto a product with no fitment. View `v_product_parts` answers "which part is letter B in product X" and "which products use this part".

`family_name` is the shared name across variants, such as Ana. `color`, `size`, and `material` describe that one product in ordinary words. None of the four is a lookup code, and none is copied onto a part.

## Audit columns
- Catalog tables: `created_at`, `created_by`, `updated_at`, `updated_by` (references `profiles`). Triggers set them; `created_*` cannot be altered.
- `movements`: `created_by`, `created_at`. `stock`: `updated_by`, `updated_at` (set by `apply_movement()`).
- With no signed-in user (service key, SQL editor, imports) the author is the `system` profile.
- A profile is created automatically when a user is added to Supabase Auth. Username = email text before `@`, lowercased, `+tag` and invalid characters removed; duplicates become `name2`, `name3`.

## Key behaviours
- `normalize_part_number(text)` uppercases and strips non-alphanumerics. `alias_normalized` is a generated column.
- `resolve_part_code(text)` returns candidate parts for a scanned code (silverton_sku or alias). More than one row means ambiguity; the UI must ask.
- `apply_movement(...)` is the only write path for stock. It serializes per part, enforces no-negative stock, and is idempotent.
- Movement shapes: receive (to only), issue (from only), move (both, different), adjust (exactly one side, note required).
- Views: `part_stock_totals` (on hand and low-stock flag), `v_product_parts`.

## Permissions
Row-level security is on for every table. The project does not auto-expose tables, so the migration grants access explicitly: signed-in users read everything and edit catalog tables; `stock` and `movements` are read-only to clients; the anonymous role has no access.

## Flexible attributes
`parts.attributes` (JSONB) holds category-specific fields (thread size, finish, handedness). Promote a field to a real column once it is used everywhere.

## GigaCloud Parts locations
- Gigacloud is a 3rd party logistics company that handles many spares. we do not have visibility to their warehouse layout, but this is ok. We only need to know what parts they have and inventory quantities. we expect to download updated inventory spreadsheets and update our GigaCloud data accordingly, and users of our system can place spare orders to GigaCloud as necessary. We can reference all GigaCloud inventory as located in a single bin or receiving location. That location is `GC-RECV`.
- A GigaCloud row is matched on the factory MPN. The item code is an unverified supplier alias from source GigaCloud. A row that matches nothing becomes one part, named from the report's name column. The report has no category or color, so those parts use category `HOLD` and color `NON`. The SKU stays until that part is retired. In-stock quantity is received into `GC-RECV`. A zero quantity creates no movement. Loading the same report again does not add the quantity a second time. Finished goods in the file are kept and can be ignored.
