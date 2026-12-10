-- The asset Archive action now deactivates. Rows it already archived come back onto the list as inactive.
UPDATE assets SET status = 'inactive', updated_at = now() WHERE status = 'archived';
