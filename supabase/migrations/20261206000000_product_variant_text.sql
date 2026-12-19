-- Product variant text. These are the furniture product's own words.
-- They are not foreign keys to colors or sizes, and they are not part of a silverton_sku.

alter table products
  add column family_name text,
  add column color text,
  add column size text,
  add column material text;

comment on column products.family_name is 'Shared product name across variants, for example Ana. Not a parent product.';
comment on column products.color is 'Free text. Not a colors.color_code.';
comment on column products.size is 'Free text. Not a sizes.size_code.';
comment on column products.material is 'Free text, such as a fabric name.';
