-- The applied schema still limits category and color to 3 characters
-- and size to 1 character. Seed data uses longer codes (RAIL, CK).

alter table categories drop constraint categories_category_code_check;
alter table categories add constraint categories_category_code_check
  check (category_code ~ '^[A-Z]{1,8}$');

alter table colors drop constraint colors_color_code_check;
alter table colors add constraint colors_color_code_check
  check (color_code ~ '^[A-Z0-9]{1,8}$');

alter table sizes drop constraint sizes_size_code_check;
alter table sizes add constraint sizes_size_code_check
  check (size_code ~ '^[A-Z0-9]{1,8}$');
