# Process flows

## 1. Find and pick (default screen)
The screen a user lands on, on the phone and on the desk. On hand is shown only for the part that was scanned or typed. The usual job is to find a part and ship it. External orders identify a part by manufacturer number or product name; they do not carry a silverton_sku.

```mermaid
flowchart TD
  A["Find: number or product name"] --> B{"What was entered?"}
  B -- "Part number" --> C["resolve_part_code"]
  C --> D{"Matches"}
  D -- "0" --> E["Not in the catalog"]
  D -- "2 or more" --> F["Choose the part"] --> G
  D -- "1" --> G["Part screen"]
  B -- "Product name" --> H["Products that match"] --> I["Parts for the chosen product"]
  I --> G
  G --> J["SKU, part details, assembly letter, stock by bin and warehouse"]
  J --> K{"Qty in the user's warehouse?"}
  K -- no --> L["Show who has it. Pick stays off. Pass the order on."]
  K -- yes --> M["Pick"]
  M --> N["Scan the bin QR in this warehouse"]
  N --> O{"That bin holds this part?"}
  O -- no --> N
  O -- yes --> P["Quantity, default 1"]
  P --> Q["apply_movement type pick, from that bin, new idempotency key"]
  Q --> R{"Success?"}
  R -- yes --> S["Confirmation, back to Find"]
  R -- "insufficient stock" --> P
```

A part number is a manufacturer number, a supplier number, or a silverton_sku. Matching ignores case, spaces, and dashes. A manufacturer or supplier number resolves only when it is an alias of the part. An unknown number on this screen is a miss. Creating a part or saving an alias belongs on Receive.

A product name lists matching products, then the parts tied to the chosen product. Each part shows `parts.assembly_letter` when that letter is known. Fitment stays unused until the factory sends a comprehensive model, so this list is empty until parts are tied to products. The letter on that future list is still the letter on the part.

Stock in every bin and every warehouse is visible. The user's warehouse is marked. Pick is available only for a bin in that warehouse. A user who has none on hand passes the order to a facility that does. Scanning the bin is required because one warehouse can hold the part in several places. The scan must be a location in the user's warehouse that has this part.

Pick writes a `pick` movement: quantity leaves the scanned bin and has no destination. It is a customer shipment. Issue stays the path for missing, wrong, or damaged stock.

## 2. Receive, move, and issue
```mermaid
flowchart TD
  A["Mode: Receive, Move, or Issue"] --> B["Scan location label"]
  B --> C{"Location found?"}
  C -- no --> C1["Error: unknown location"] --> B
  C -- yes --> D["Scan part code"]
  D --> E["resolve_part_code"]
  E --> F{"Matches"}
  F -- "0" --> U["Unknown code flow"]
  F -- "1" --> G["Show part, photo, current qty"]
  F -- "2 or more" --> H["Ask user to choose part"] --> G
  G --> I["Confirm quantity, default 1"]
  I --> J["Move needs destination: scan second location"]
  J --> K["apply_movement with new idempotency key"]
  I --> K
  K --> L{"Success?"}
  L -- yes --> M["Confirmation, ready for next scan"] --> D
  L -- "insufficient stock" --> N["Show error with current qty"] --> I
```
Scanning matches a silverton_sku or any alias, with or without dashes. In Receive the scanned location is the destination. In Issue it is the source. In Move it is the source and a second scan sets the destination. A part with no bin yet is received into that warehouse's receiving location. Putting it away is a move from receiving to a bin. Quantity at receiving counts as on hand.

On Move, an unknown number is a miss. Create the part on Receive, then move it. A successful move stays on the same source location so the next part can be scanned. The quantity defaults to 1. The destination must be a different location.

## 3. Unknown code
```mermaid
flowchart TD
  U["Code not found"] --> Q{"Link or create?"}
  Q -- "Link to existing" --> S["Search by SKU, name, photo"] --> P["Choose part"] --> V["Add alias, verified = false, source selected"]
  Q -- "Create new" --> N["Choose category, color, optional size; enter name, UoM"] --> W["Save part: database generates silverton_sku; save alias"]
  V --> R["Return to scan flow with the part"]
  W --> R
```
Unverified aliases are flagged for an admin to confirm.

## 4. Cycle count (Count mode)
```mermaid
flowchart TD
  A["Scan location"] --> B["Scan part"] --> C["Enter counted qty"]
  C --> D{"Differs from system qty?"}
  D -- no --> E["Record count, no change"]
  D -- yes --> F["Require note"] --> G["apply_movement type adjust for the difference"]
  E --> H["Next part"]
  G --> H
```

## 5. Part merge (SHOULD, later slice)
```mermaid
flowchart TD
  A["Admin selects duplicate and survivor"] --> B["Preview: aliases, stock, history affected"]
  B --> C["Confirm"] --> D["Repoint aliases, stock, movements, supplier_parts"]
  D --> E["Mark duplicate superseded_by survivor"] --> F["Write merge log"]
```
Alias conflicts (same normalized number and source on both parts) must be resolved before the merge proceeds.

## 6. Capturing fitment later (SHOULD)
Fitment is often learned after a part is already in stock. It never blocks receiving or scanning.
```mermaid
flowchart TD
  A["Part exists, fitment unknown"] --> B{"What is learned?"}
  B -- "Fits a product" --> C["Add row for part and product, letter blank"]
  B -- "Letter in instructions" --> D["Set assembly letter on the row"]
  B -- "New product, similar to another" --> E["Copy fitment from another product, one time"] --> F["Adjust letters and parts for the new product"]
  D --> G{"Letter already used in this product?"}
  G -- yes --> H["Error: pick the correct part or letter"]
  G -- no --> I["Saved"]
```
Each product is independent: copying never links the two products.

## 7. Spreadsheet import
Spreadsheet import capabilities should include parts, products, and locations. Part Import generates the silverton_sku. 
Products should be imported by .csv, aliases, and which part fits which product are unknown at that point and are typed in later by hand.

A future factory file may import aliases, and fitment together once its columns are consistent across products and BOMs. Those rows will name the silverton_sku that already exists. Scanning an unknown code is separate: the scanned number is saved as an alias when that part is created.
