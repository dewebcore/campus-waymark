-- Run after the catalog and all metadata columns exist.
PRAGMA table_info('catalog');
PRAGMA index_list('catalog');
SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'catalog';
SELECT id, university, area, title, status, verification, kind, source
FROM catalog
WHERE id IN ('seed-oau-admissions','seed-oau-calendars','seed-oau-student-affairs')
ORDER BY id;
SELECT university, area, status, COUNT(*) AS records
FROM catalog GROUP BY university, area, status
ORDER BY university, area, status;
