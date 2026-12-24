-- Seed script for DoC Yellow Form & Co-Curricular Claims Portal
INSERT INTO clubs (code, name) VALUES
  ('DOC_ANALYTICA', 'DoC Analytica'),
  ('DOCMUNSOC', 'DOCMUN Society'),
  ('CUCA', 'Commerce Association (CUCA)')
ON CONFLICT (code) DO NOTHING;

INSERT INTO users_roles (email, full_name, role, club_id) VALUES
  ('anusha.iyer@christuniversity.in', 'Dr. Anusha Srinivasan Iyer', 'ASSOCIATE_HOD', NULL),
  ('doc.office@christuniversity.in', 'DoC Claims Office', 'DOC_OFFICE_ADMIN', NULL),
  ('arjun.menon@christuniversity.in', 'Prof. Arjun Menon', 'FACULTY_COORDINATOR', NULL),
  ('meera.nair@christuniversity.in', 'Dr. Meera Nair', 'FACULTY_COORDINATOR', NULL),
  ('rohan.kulkarni@christuniversity.in', 'Prof. Rohan Kulkarni', 'FACULTY_COORDINATOR', NULL),
  ('analytica.lead@christuniversity.in', 'Riya Sharma', 'CLUB_LEAD', (SELECT id FROM clubs WHERE code = 'DOC_ANALYTICA')),
  ('docmun.lead@christuniversity.in', 'Kabir Verma', 'CLUB_LEAD', (SELECT id FROM clubs WHERE code = 'DOCMUNSOC'))
ON CONFLICT (email) DO NOTHING;

INSERT INTO club_faculty_map (club_id, faculty_email)
SELECT (SELECT id FROM clubs WHERE code = 'DOC_ANALYTICA'), email
FROM users_roles
WHERE email IN (
  'arjun.menon@christuniversity.in',
  'meera.nair@christuniversity.in',
  'rohan.kulkarni@christuniversity.in'
)
ON CONFLICT (club_id, faculty_email) DO NOTHING;

INSERT INTO club_faculty_map (club_id, faculty_email)
SELECT (SELECT id FROM clubs WHERE code = 'DOCMUNSOC'), email
FROM users_roles
WHERE email IN (
  'meera.nair@christuniversity.in',
  'rohan.kulkarni@christuniversity.in'
)
ON CONFLICT (club_id, faculty_email) DO NOTHING;
