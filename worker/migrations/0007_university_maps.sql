ALTER TABLE universities ADD COLUMN map_center_lat REAL;
ALTER TABLE universities ADD COLUMN map_center_lon REAL;
ALTER TABLE universities ADD COLUMN map_zoom INTEGER NOT NULL DEFAULT 15 CHECK(map_zoom BETWEEN 10 AND 18);
ALTER TABLE universities ADD COLUMN map_center_status TEXT NOT NULL DEFAULT 'unconfigured' CHECK(map_center_status IN ('unconfigured','unverified','institution-verified'));
ALTER TABLE universities ADD COLUMN map_center_source TEXT NOT NULL DEFAULT '';

UPDATE universities
SET map_center_lat = 7.52,
    map_center_lon = 4.52322,
    map_zoom = 15,
    map_center_status = 'unverified'
WHERE slug = 'oau' AND map_center_lat IS NULL;
