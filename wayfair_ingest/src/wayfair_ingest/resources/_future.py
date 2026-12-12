"""Placeholders for future resource modules (not wired yet).

Recommended enable order after catalog + inventory:
  1. castlegate_orders  — PO lines/costs; confirm no customer ship-to on CG queries
  2. dropship_orders    — MUST allowlist; drop customer, shipTo, phones, emails
  3. shipments_asn      — MUST allowlist; drop recipient/address PII
  4. fulfillment_orders — MUST allowlist; customer + billing/shipping addresses
  5. reports_ads        — review fields before staging

Each module should:
  - live in resources/<name>.py
  - define its own GraphQL query + pagination
  - register a dedicated allowlist in allowlist.py
  - upsert into a new wayfair.* table via migrations/
  - ship mocked fixture tests proving assert_no_pii
"""
