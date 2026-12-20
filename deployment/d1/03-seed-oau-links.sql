-- Public OAU orientation links. Existing IDs are preserved.
INSERT INTO catalog (id, university, area, title, detail, source, status, verification, kind)
VALUES
 ('seed-oau-admissions','Obafemi Awolowo University','onboarding','Undergraduate admissions','Visit the university admissions page for published guidance.','https://oauife.edu.ng/admission-undergraduate-studies/','Published','OAU website listing','Orientation link'),
 ('seed-oau-calendars','Obafemi Awolowo University','onboarding','University calendars','Consult the university calendar page for current dates.','https://oauife.edu.ng/calendars/','Published','OAU website listing','Orientation link'),
 ('seed-oau-student-affairs','Obafemi Awolowo University','onboarding','Student Affairs','Find the university Student Affairs information page.','https://oauife.edu.ng/student-affairs/','Published','OAU website listing','Orientation link')
ON CONFLICT(id) DO NOTHING;
