-- Read-only preflight. Run before any changes.
SELECT type, name, tbl_name, sql FROM sqlite_schema
WHERE name IN ('catalog', 'catalog_university_area', 'd1_migrations')
   OR tbl_name = 'catalog'
ORDER BY type, name;
PRAGMA table_info('catalog');
PRAGMA index_list('catalog');
