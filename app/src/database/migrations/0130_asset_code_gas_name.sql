ALTER TABLE assets RENAME COLUMN tag TO code;
ALTER TABLE assets RENAME COLUMN asset_number TO serial_number;
ALTER INDEX IF EXISTS assets_site_tag_unique RENAME TO assets_site_code_unique;
ALTER INDEX IF EXISTS assets_tenant_asset_number_unique RENAME TO assets_tenant_serial_number_unique;

ALTER TABLE gas_testing_catalogue ADD COLUMN IF NOT EXISTS name varchar(255);
UPDATE gas_testing_catalogue SET name = parameter WHERE name IS NULL OR btrim(name) = '';
ALTER TABLE gas_testing_catalogue ALTER COLUMN name SET NOT NULL;
