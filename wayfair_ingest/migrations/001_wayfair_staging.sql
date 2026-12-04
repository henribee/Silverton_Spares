-- Wayfair Partner API staging schema.
-- Standalone: apply against any Postgres 15+ database.
-- Catalog / inventory only. No customer PII columns.
-- Stock/parts in other systems must not be written from this loader.

create schema if not exists wayfair;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'wayfair_loader') then
    create role wayfair_loader nologin;
  end if;
end $$;

grant usage on schema wayfair to wayfair_loader;

create table if not exists wayfair.ingest_runs (
  id              uuid primary key default gen_random_uuid(),
  resource        text not null check (resource in ('catalog', 'inventory')),
  environment     text not null check (environment in ('sandbox', 'production')),
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  status          text not null default 'running'
                  check (status in ('running', 'succeeded', 'failed')),
  pages_fetched   integer not null default 0,
  rows_upserted   integer not null default 0,
  error_summary   text,  -- sanitized; never raw payloads or secrets
  created_at      timestamptz not null default now()
);

create table if not exists wayfair.catalog_items (
  supplier_id             text not null,
  supplier_part_number    text not null,
  catalog_item_status     text,
  class_id                text,
  class_name              text,
  market_locale           text,
  market_country          text,
  market_brand            text,
  market_channel          text,
  market_segment          text,
  product_url             text,
  listing_ids             text[] not null default '{}',
  listing_live_flags      boolean[] not null default '{}',
  raw_allowlisted         jsonb not null default '{}'::jsonb,
  ingested_at             timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  last_run_id             uuid references wayfair.ingest_runs(id),
  primary key (supplier_id, supplier_part_number)
);

create index if not exists catalog_items_status_idx
  on wayfair.catalog_items (catalog_item_status);
create index if not exists catalog_items_updated_idx
  on wayfair.catalog_items (updated_at);

create table if not exists wayfair.inventory_summaries (
  supplier_id             text not null,
  supplier_part_number    text not null,
  sku                     text,
  product_name            text,
  manufacturer_part_id    text,
  options                 text,
  quantity_on_hand_total  integer,
  -- Allowlisted shape only: [{ "warehouse_id": "...", "quantity_on_hand": 0 }]
  warehouse_quantities    jsonb not null default '[]'::jsonb,
  raw_allowlisted         jsonb not null default '{}'::jsonb,
  ingested_at             timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  last_run_id             uuid references wayfair.ingest_runs(id),
  primary key (supplier_id, supplier_part_number)
);

create index if not exists inventory_summaries_updated_idx
  on wayfair.inventory_summaries (updated_at);

grant select, insert, update on
  wayfair.ingest_runs,
  wayfair.catalog_items,
  wayfair.inventory_summaries
  to wayfair_loader;

grant usage, select on all sequences in schema wayfair to wayfair_loader;

comment on schema wayfair is
  'Staging for Wayfair Partner API pulls. Catalog/inventory only; no customer PII.';
comment on table wayfair.catalog_items is
  'Allowlisted Catalog Read API V2 supplierCatalogItems rows.';
comment on table wayfair.inventory_summaries is
  'Allowlisted InventorySummaryList / on-hand summaries.';
