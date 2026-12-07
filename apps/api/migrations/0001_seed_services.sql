-- Core V1 services. Real data, not demo: every wedding gets these.
-- Ids are fixed so seeds and tests can refer to them.
INSERT INTO services (id, slug, name, sort) VALUES
  ('svc_decoration',   'decoration',   'Decoration',    10),
  ('svc_photography',  'photography',  'Photography',   20),
  ('svc_catering',     'catering',     'Catering',      30),
  ('svc_dj',           'dj',           'DJ',            40),
  ('svc_mahal',        'mahal',        'Mahal / Venue', 50),
  ('svc_makeup',       'makeup',       'Makeup',        60),
  ('svc_transport',    'transport',    'Transport',     70),
  ('svc_return_gifts', 'return_gifts', 'Return gifts',  80);
