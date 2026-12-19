# Open questions

- [ ] Process requirements and flows are still under review (docs/01 and docs/03 are drafts). These have been reviewed and are good to move forward.
- [ ] Do any parts need serial or lot tracking? (Assumed no.) NO.
- [ ] Are there quantities in fractions (e.g. metres of trim) or only whole units? No fractions.
- [ ] Role needs in v1: scanners vs admins? (Starter policy lets any signed-in user edit catalog data.) Yes, lets have the ability to separate users and admins.
- [ ] Who may edit usernames? (Starter: users edit their own; admins via dashboard.) This is the correct understanding.
- [ ] Color codes are 3 characters and size codes 2 characters. Assumed letters or digits, stored uppercase; confirm digits are wanted. (A single-character size allows at most 36 sizes.) Category, color, and size are 1 to 8 characters. Category is letters only. Color and size allow letters or digits.
- [ ] Use the stricter suffix alphabet (also drop S, Z, B, 5, 2, 8) if labels are small or hand-read? For the part numbers use a stricter alphabet, but do NOT drop S, Z, B, 5, 2, 8.
- [ ] Priority of fitment features (REQ-050 to REQ-054): confirm SHOULD vs MUST. Currently this is SHOULD, but don't preclude the ability to implement this.
- [ ] Is there patchy Wi-Fi where scanning happens (offline queue priority)? It is possible, or where the user may want to build a list for label printing.
- [ ] Which barcode formats appear on existing parts (UPC/EAN, Code 128, QR, none)? We expect code 128, but we will test further if others appear.
- [ ] Label printer model and label sizes? The label printer is the Munbyn RW401AP, we can use code 128  (+ text) for SKU labels. SKU labels will be 3"x2" and location labels (QR code + text) are 2"x1" or 3"x2". 
- [ ] One warehouse or several? Depth of the location hierarchy? There is one warehouse per geographical location, currently there are 4 geographical locations. The hierarchy should be warehouse-zone-bin, with a generic "receiving" location to hold parts until a bin location is assigned.
- [ ] Source of existing part data (spreadsheet, ERP export)? How messy are duplicates? How will existing parts get silverton_skus assigned? We need to be able to import parts, products, and locations. The import of parts creates the silverton_sku. Products, aliases, and fitment may be unknown and are updated manually. A future factory file may import those once the product and BOM columns are consistent. Scanning an unknown code still saves that scanned number as an alias.
- [ ] Should Issue require a reason (repair, sale, damaged)? No, it will be assumed missing, wrong, or damaged.
- [ ] Who approves unverified aliases? Admins.
