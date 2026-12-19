-- Factory assembly letter for the part itself. Optional.
-- This is not the letter on part_fits_product, which belongs to one product's instructions.

alter table parts
  add column assembly_letter text;

alter table parts
  add constraint parts_assembly_letter_check
  check (assembly_letter is null or assembly_letter ~ '^[A-Z0-9]{1,2}$');

create trigger trg_parts_assembly_letter_upcase
  before insert or update on parts
  for each row execute function upcase_column('assembly_letter');

comment on column parts.assembly_letter is
  'Factory letter for this part, 1 or 2 letters or digits. Null when unknown. Not the fitment letter.';
