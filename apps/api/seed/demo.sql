-- DEMO DATA. Made-up vendors and starter Learn articles for Thanjavur.
-- Every vendor is is_demo = 1 and has "(Demo)" in its name. No real phone numbers.
-- Admin edits or deletes these one by one. Safe to run twice (INSERT OR IGNORE).

INSERT OR IGNORE INTO vendors (id, service_id, name, area, about, phone, price_notes, is_demo) VALUES
  ('demo_v_deco_1',  'svc_decoration',   'Kaveri Decor (Demo)',          'Medical College Road', 'Flower and stage decoration for weddings and receptions.', NULL, NULL, 1),
  ('demo_v_deco_2',  'svc_decoration',   'Thoranam Stage Works (Demo)',  'Nanjikottai Road',     'Traditional banana-leaf and marigold themes.',            NULL, NULL, 1),
  ('demo_v_photo_1', 'svc_photography',  'Big Temple Frames (Demo)',     'Old Bus Stand',        'Candid and traditional photography, drone on request.',   NULL, NULL, 1),
  ('demo_v_photo_2', 'svc_photography',  'Silk Light Studio (Demo)',     'Srinivasapuram',       'Traditional photography and wedding films.',              NULL, NULL, 1),
  ('demo_v_cater_1', 'svc_catering',     'Vazhai Ilai Caterers (Demo)',  'Karanthai',            'Traditional vegetarian wedding feasts on banana leaf.',   NULL, NULL, 1),
  ('demo_v_cater_2', 'svc_catering',     'Delta Feast Caterers (Demo)',  'Vallam',               'Veg and non-veg menus for receptions.',                   NULL, NULL, 1),
  ('demo_v_dj_1',    'svc_dj',           'Beat Mahal DJ (Demo)',         'Arulananda Nagar',     'DJ and sound for sangeet and reception.',                 NULL, NULL, 1),
  ('demo_v_dj_2',    'svc_dj',           'Thalam Sound and Lights (Demo)','Kumbakonam Road',     'Sound systems and stage lighting.',                       NULL, NULL, 1),
  ('demo_v_mahal_1', 'svc_mahal',        'Ponni Kalyana Mandapam (Demo)','Medical College Road', 'AC hall for about 600 guests, dining hall below.',        NULL, NULL, 1),
  ('demo_v_mahal_2', 'svc_mahal',        'Sarabhoji Hall (Demo)',        'Old Bus Stand',        'Mid-size hall for about 350 guests.',                     NULL, NULL, 1),
  ('demo_v_makeup_1','svc_makeup',       'Mallige Bridal Studio (Demo)', 'Srinivasapuram',       'Bridal makeup, hair and saree draping.',                  NULL, NULL, 1),
  ('demo_v_makeup_2','svc_makeup',       'Kolam Makeovers (Demo)',       'Nanjikottai Road',     'Bridal and family makeup, home visits.',                  NULL, NULL, 1),
  ('demo_v_trans_1', 'svc_transport',    'Cauvery Travels (Demo)',       'Vallam',               'Guest vans and buses, decorated wedding car.',            NULL, NULL, 1),
  ('demo_v_trans_2', 'svc_transport',    'Tanjore Cabs (Demo)',          'Karanthai',            'Cars for family pickup and drop.',                        NULL, NULL, 1),
  ('demo_v_gift_1',  'svc_return_gifts', 'Thamboolam Gifts (Demo)',      'Arulananda Nagar',     'Return gift bags, brass items and thamboolam sets.',      NULL, NULL, 1),
  ('demo_v_gift_2',  'svc_return_gifts', 'Art Plate Gifts (Demo)',       'Kumbakonam Road',      'Thanjavur art plates and custom return gifts.',           NULL, NULL, 1);

-- Starter Learn articles: one per service, no prices (admin adds real ranges later).
INSERT OR IGNORE INTO learn_articles (id, service_id, title, intro, price_range, steps_json, faq_json, published) VALUES
  ('demo_l_deco',  'svc_decoration',   'Wedding decoration',  'Stage, entrance and hall decoration set the look of the whole day.', NULL,
   '["Decide your style and colours","Share your hall name and date","See samples and pick one","Confirm and pay the advance"]',
   '[{"q":"How early should I book?","a":"Two to three months before the date is common for muhurtham season."}]', 1),
  ('demo_l_photo', 'svc_photography',  'Wedding photography', 'Photos and video are what you keep after the day.', NULL,
   '["Choose candid, traditional or both","Decide which events to cover","Compare sample albums","Confirm the booking"]',
   '[{"q":"Candid or traditional?","a":"Many couples take both: traditional for family photos, candid for moments."}]', 1),
  ('demo_l_cater', 'svc_catering',     'Wedding catering',    'Food is what guests remember most.', NULL,
   '["Fix the guest count","Choose veg or veg and non-veg","Taste a sample menu","Confirm the menu and count"]',
   '[{"q":"When do I give the final count?","a":"Usually one week before the wedding."}]', 1),
  ('demo_l_dj',    'svc_dj',           'DJ and sound',        'Music for sangeet, reception and entry.', NULL,
   '["Pick the events that need music","Share your song list","Check the hall power and timing rules","Confirm"]',
   '[{"q":"Is there a time limit?","a":"Many halls stop loud music at night. Ask the hall first."}]', 1),
  ('demo_l_mahal', 'svc_mahal',        'Mahal and venue',     'The hall decides your date, guest count and much of the budget.', NULL,
   '["Fix the date and guest count","Visit two or three halls","Check dining, parking and rooms","Pay the advance to block the date"]',
   '[{"q":"Should I book the hall first?","a":"Yes. Most other bookings depend on the hall and date."}]', 1),
  ('demo_l_makeup','svc_makeup',       'Bridal makeup',       'Makeup, hair and saree draping for the bride and family.', NULL,
   '["Choose your look","Book a trial","Plan timing for each event","Confirm"]',
   '[{"q":"Do I need a trial?","a":"A trial is the best way to avoid surprises on the day."}]', 1),
  ('demo_l_trans', 'svc_transport',    'Transport',           'Getting family and guests to the hall on time.', NULL,
   '["Count guests who need travel","List pickup points and times","Book vans or cars","Share the plan with family"]',
   '[{"q":"Do I need a decorated car?","a":"It is optional. Many families use one for the couple only."}]', 1),
  ('demo_l_gift',  'svc_return_gifts', 'Return gifts',        'A thank-you gift for every guest.', NULL,
   '["Fix the count","Pick a gift type","See samples","Order early for packing time"]',
   '[{"q":"How many should I order?","a":"Guest count plus about ten percent extra is common."}]', 1);

-- Where real vendors exist, demo vendors are not recommended (admin can switch them back on).
UPDATE vendors SET active = 0 WHERE is_demo = 1 AND service_id IN (SELECT service_id FROM vendors WHERE is_demo = 0);

-- Marker so the deploy never loads the demo data twice.
INSERT OR IGNORE INTO job_runs (id, job, started_at, finished_at, status, detail)
  VALUES ('demo_seed', 'demo_seed', CAST(unixepoch('subsec') * 1000 AS integer), CAST(unixepoch('subsec') * 1000 AS integer), 'ok', 'demo data loaded');
