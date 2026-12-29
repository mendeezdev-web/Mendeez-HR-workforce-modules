-- The Edit: the looks on mendeez.com/pages/the-edit and every photo uploaded for them.
-- The list and the photos come from the old dashboard (data/creative_looks.json and data/app/creative_looks.json, as they
-- were on 2026-12-29): 20 looks, 20 uploaded photos. Public names and picture addresses only.
-- Until this is run the page "The Edit photos" says so, and nothing can be uploaded there.
-- At the end: the approval step of the product uploader.
-- Run 0025 first. Only adds. Safe to run twice: a look or photo that is already there is left as it is.

create table if not exists public.app_edit_looks (
  no          integer primary key,                   -- the number in the name of the photo's file, and so on the page
  name        text    not null,
  tab         text    not null default '',
  sort        integer not null default 0,
  pieces      jsonb   not null default '[]'::jsonb,  -- [{ "title", "url" }]
  known_issue text    not null default '',
  first_url   text    not null default ''
);

create table if not exists public.app_edit_photos (
  id           bigint generated always as identity primary key,
  look_no      integer     not null references public.app_edit_looks (no),
  shopify_id   text        not null,
  url          text        not null,
  width        integer,
  height       integer,
  bytes        integer,
  note         text        not null default '',
  status       text        not null default 'ready' check (status in ('ready', 'taken_off')),  -- taken_off = its rebuild was undone
  page_change  bigint,                               -- the row of app_shopify_changes that put it on the page
  created_by   text        not null,
  created_at   timestamptz not null default now(),
  unique (look_no, shopify_id, created_at)
);
create index if not exists app_edit_photos_look on public.app_edit_photos (look_no, created_at desc);

alter table public.app_edit_looks enable row level security;
alter table public.app_edit_photos enable row level security;
revoke all on table public.app_edit_looks, public.app_edit_photos from anon, authenticated;
grant select, insert, update on table public.app_edit_looks, public.app_edit_photos to service_role;

insert into public.app_edit_looks (no, name, tab, sort, pieces, known_issue, first_url) values
  (1, 'Earth', 'Winter', 1, '[{"title": "Textured Sweatshirt - Chocolate Brown", "url": "https://mendeez.com/products/textured-sweatshirt-chocolate-brown"}, {"title": "Pintex Trouser - Cream", "url": "https://mendeez.com/products/pintex-trouser-cream"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look1-earth-firstversion.jpg?v=1795451270'),
  (2, 'Weekend', 'Winter', 2, '[{"title": "Duck Print Terry Sweatshirt - Grey", "url": "https://mendeez.com/products/duck-print-terry-sweatshirt-grey"}, {"title": "All Day Pants - Navy Blue", "url": "https://mendeez.com/products/navy-blue-all-day-pants"}]'::jsonb, 'The small script under the duck embroidery is not readable.', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look2-weekend-firstversion.jpg?v=1795451275'),
  (3, 'Smart', 'Winter', 3, '[{"title": "Half-Zip Mock Neck Sweatshirt - Black", "url": "https://mendeez.com/products/half-zip-mock-neck-sweatshirt-black"}, {"title": "All Day Pants - Light Grey", "url": "https://mendeez.com/products/all-day-pants-taupe"}]'::jsonb, 'The pants waist is drawn like a normal chino. The real pants have an elastic waist.', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look3-smart-firstversion.jpg?v=1795451280'),
  (4, 'Street', 'Winter', 4, '[{"title": "Color Block Pullover Hoodie - Olive Green", "url": "https://mendeez.com/products/color-block-pullover-hoodie-olive-green"}, {"title": "Pintex Trouser - Black", "url": "https://mendeez.com/products/pintex-trouser-black"}]'::jsonb, 'The face is slightly soft: it was swapped in a second pass.', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look4-street-firstversion.jpg?v=1795451286'),
  (5, 'Monochrome', 'Winter', 5, '[{"title": "Regular Fit Crew Neck T-Shirt - White", "url": "https://mendeez.com/products/regular-fit-crew-neck-t-shirt-white-0026847"}, {"title": "Printed Pullover Hoodie \u2013 Black & White", "url": "https://mendeez.com/products/pullover-printed-hoodie-black-white"}, {"title": "Cargo Pants - Black", "url": "https://mendeez.com/products/cargo-black-pants"}, {"title": "Beanie - Black", "url": "https://mendeez.com/products/beanie-black-verticle"}]'::jsonb, 'The small label at the hoodie hem has garbled text.', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look5-monochrome-firstversion.jpg?v=1795451290'),
  (6, 'Outdoors', 'Winter', 6, '[{"title": "Regular Fit Crew Neck T-Shirt - Heather Grey", "url": "https://mendeez.com/products/regular-fit-crew-neck-t-shirt-heather-grey-0026832"}, {"title": "Camo Pullover Hoodie \u2013 Olive Green", "url": "https://mendeez.com/products/camo-pullover-hoodie-olive-green"}, {"title": "All Day Pants - Olive Brown", "url": "https://mendeez.com/products/all-day-pants-olive-brown"}, {"title": "Beanie - Brown", "url": "https://mendeez.com/products/beanie-brown"}]'::jsonb, 'The small label at the hoodie hem has garbled text.', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look6-outdoors-firstversion.jpg?v=1795451296'),
  (19, 'Layers', 'Winter', 7, '[{"title": "Regular Fit Quilted Zip-Up Hoodie - Cream White", "url": "https://mendeez.com/products/regular-fit-quilted-zip-up-hoodie-cream-white"}, {"title": "Regular Fit Crew Neck T-Shirt - Charcoal Grey", "url": "https://mendeez.com/products/regular-fit-crew-neck-t-shirt-charcoal-grey-0026822"}, {"title": "Pintex Trouser - Chocolate", "url": "https://mendeez.com/products/pintex-trouser-chocolate"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look19-layers-v5c.jpg?v=1796212162'),
  (20, 'Camo', 'Winter', 8, '[{"title": "Camo Pullover Hoodie \u2013 Black & Olive", "url": "https://mendeez.com/products/camo-pullover-hoodie-black-olive"}, {"title": "Cargo Pants - Olive Green", "url": "https://mendeez.com/products/cargo-olive-green-pants"}, {"title": "Beanie - Black", "url": "https://mendeez.com/products/beanie-black"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look20-camo-v5c.jpg?v=1796212170'),
  (7, 'Marine', 'Comfort', 9, '[{"title": "Marine Embroidered Terry Sweatshirt - Navy Blue", "url": "https://mendeez.com/products/marine-embroidered-terry-sweatshirt-navy-blue"}, {"title": "Jogger Pants - Beige", "url": "https://mendeez.com/products/jogger-pants-beige"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look7-marine-firstversion.jpg?v=1795452489'),
  (8, 'Charcoal', 'Comfort', 10, '[{"title": "Waffle Knit Sweatshirt - Charcoal", "url": "https://mendeez.com/products/waffle-knit-sweatshirt-charcoal"}, {"title": "Pintex Trouser - Black", "url": "https://mendeez.com/products/pintex-trouser-black"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look8-charcoal-firstversion.jpg?v=1795452494'),
  (9, 'Olive', 'Comfort', 11, '[{"title": "Waffle Knit Sweatshirt - Olive Green", "url": "https://mendeez.com/products/waffle-knit-sweatshirt-olive-green"}, {"title": "Jogger Pants - Off-White", "url": "https://mendeez.com/products/jogger-pants-off-white"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look9-olive-firstversion.jpg?v=1795452499'),
  (10, 'Sand', 'Comfort', 12, '[{"title": "Waffle Knit Sweatshirt - Beige", "url": "https://mendeez.com/products/waffle-knit-sweatshirt-beige"}, {"title": "Pintex Trouser - Chocolate", "url": "https://mendeez.com/products/pintex-trouser-chocolate"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look10-sand-firstversion.jpg?v=1795452474'),
  (17, 'Oversized', 'Comfort', 13, '[{"title": "Ottoman Oversized Crew Neck Tee - Grey", "url": "https://mendeez.com/products/ottoman-oversized-crew-neck-tee-grey"}, {"title": "All Day Pants - Black", "url": "https://mendeez.com/products/black-all-day-pants"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look17-oversized-firstversion.jpg?v=1795521530'),
  (18, 'Polo', 'Comfort', 14, '[{"title": "Jacquard Textured Polo - Thunder Grey", "url": "https://mendeez.com/products/jacquard-textured-polo-thunder-grey"}, {"title": "Classic Straight Pants - Sand", "url": "https://mendeez.com/products/classic-straight-pants-sand"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look18-polo-firstversion.jpg?v=1795521535'),
  (15, 'Lounging Maroon', 'Comfort', 15, '[{"title": "Regular Fit Crew Neck T-Shirt - White", "url": "https://mendeez.com/products/regular-fit-crew-neck-t-shirt-white-0026847"}, {"title": "Jersey Pajamas - Maroon", "url": "https://mendeez.com/products/jersey-pajamas-maroon"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look15-lounging-maroon-firstversion_3584e60a-8614-4a46-8752-18f47c303127.jpg?v=1795517855'),
  (16, 'Lounging Black', 'Comfort', 16, '[{"title": "Regular Fit Crew Neck T-Shirt - Heather Grey", "url": "https://mendeez.com/products/regular-fit-crew-neck-t-shirt-heather-grey-0026832"}, {"title": "Jersey Pajamas - Black", "url": "https://mendeez.com/products/jersey-pajamas-black"}]'::jsonb, 'The waistband label is there but its text is not readable.', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look16-lounging-black-firstversion_609e156f-80b6-40bc-a435-446ddaf97244.jpg?v=1795517900'),
  (13, 'Tailored Black', 'Premium', 17, '[{"title": "Linen Blazer - Black", "url": "https://mendeez.com/products/linen-black-blazer"}, {"title": "Linen Regular Fit Shirt - White", "url": "https://mendeez.com/products/linen-regular-fit-shirt-white"}, {"title": "Pleated Pants - Black", "url": "https://mendeez.com/products/pleated-pants-black"}]'::jsonb, 'The floor still shows a soft patch of light that the other looks do not have.', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look13-tailored-black-firstversion.jpg?v=1795517319'),
  (14, 'Tailored Beige', 'Premium', 18, '[{"title": "Textured Blazer - Beige", "url": "https://mendeez.com/products/textured-blazer-beige"}, {"title": "Linen Regular Fit Shirt - Sky Blue", "url": "https://mendeez.com/products/linen-regular-fit-shirt-sky-blue"}, {"title": "Pleated Pants - Navy Blue", "url": "https://mendeez.com/products/pleated-pants-navy-blue"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look14-tailored-beige-firstversion.jpg?v=1795517326'),
  (11, 'Day', 'Premium', 19, '[{"title": "Linen Regular Fit Shirt - Oat Textured", "url": "https://mendeez.com/products/linen-regular-fit-shirt-oat-textured"}, {"title": "Pintex Trouser - Navy", "url": "https://mendeez.com/products/pintex-trouser-navy"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look11-day-firstversion.jpg?v=1795452479'),
  (12, 'Evening', 'Premium', 20, '[{"title": "Linen Regular Fit Shirt - Black", "url": "https://mendeez.com/products/linen-regular-fit-shirt-black"}, {"title": "Pintex Trouser - Cream", "url": "https://mendeez.com/products/pintex-trouser-cream"}]'::jsonb, '', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-winter-edit-look12-evening-firstversion.jpg?v=1795452484')
on conflict (no) do nothing;

insert into public.app_edit_photos (look_no, shopify_id, url, width, height, bytes, note, created_by, created_at) values
  (1, 'gid://shopify/MediaImage/47300224188525', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look1-earth-creative-202612041557.jpg?v=1796381870', 1000, 1500, 365067, '', 'creative@mendeez.com', '2026-12-04 15:57:00+05'),
  (2, 'gid://shopify/MediaImage/47300225400941', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look2-weekend-creative-202612041558.jpg?v=1796381885', 1000, 1500, 299940, '', 'creative@mendeez.com', '2026-12-04 15:58:00+05'),
  (3, 'gid://shopify/MediaImage/47300225892461', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look3-smart-creative-202612041558.jpg?v=1796381897', 1000, 1500, 406032, '', 'creative@mendeez.com', '2026-12-04 15:58:00+05'),
  (4, 'gid://shopify/MediaImage/47300228808813', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look4-street-creative-202612041558.jpg?v=1796381927', 1000, 1500, 373491, '', 'creative@mendeez.com', '2026-12-04 15:58:00+05'),
  (5, 'gid://shopify/MediaImage/47300231299181', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look5-monochrome-creative-202612041600.jpg?v=1796382002', 1000, 1500, 367416, '', 'creative@mendeez.com', '2026-12-04 16:00:00+05'),
  (6, 'gid://shopify/MediaImage/47300235329645', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look6-outdoors-creative-202612041600.jpg?v=1796382012', 1000, 1500, 525902, '', 'creative@mendeez.com', '2026-12-04 16:00:00+05'),
  (7, 'gid://shopify/MediaImage/47300244963437', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look7-marine-creative-202612041602.jpg?v=1796382142', 1000, 1500, 435311, '', 'creative@mendeez.com', '2026-12-04 16:02:00+05'),
  (8, 'gid://shopify/MediaImage/47300245454957', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look8-charcoal-creative-202612041602.jpg?v=1796382156', 1000, 1500, 417674, '', 'creative@mendeez.com', '2026-12-04 16:02:00+05'),
  (9, 'gid://shopify/MediaImage/47300275994733', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look9-olive-creative-202612041608.jpg?v=1796382499', 1000, 1500, 451928, '', 'creative@mendeez.com', '2026-12-04 16:08:00+05'),
  (10, 'gid://shopify/MediaImage/47300276420717', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look10-sand-creative-202612041608.jpg?v=1796382511', 1000, 1500, 436069, '', 'creative@mendeez.com', '2026-12-04 16:08:00+05'),
  (11, 'gid://shopify/MediaImage/47300342939757', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look11-day-creative-202612041609.jpg?v=1796382593', 1000, 1500, 408830, '', 'creative@mendeez.com', '2026-12-04 16:09:00+05'),
  (12, 'gid://shopify/MediaImage/47300402085997', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look12-evening-creative-202612041610.jpg?v=1796382606', 1000, 1500, 388724, '', 'creative@mendeez.com', '2026-12-04 16:10:00+05'),
  (13, 'gid://shopify/MediaImage/47300279763053', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look13-tailored-black-creative-202612041609.jpg?v=1796382573', 1000, 1500, 388406, '', 'creative@mendeez.com', '2026-12-04 16:09:00+05'),
  (14, 'gid://shopify/MediaImage/47300279894125', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look14-tailored-beige-creative-202612041609.jpg?v=1796382576', 1000, 1500, 405909, '', 'creative@mendeez.com', '2026-12-04 16:09:00+05'),
  (15, 'gid://shopify/MediaImage/47300277764205', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look15-lounging-maroon-creative-202612041609.jpg?v=1796382548', 1000, 1500, 390824, '', 'creative@mendeez.com', '2026-12-04 16:09:00+05'),
  (16, 'gid://shopify/MediaImage/47300279468141', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look16-lounging-black-creative-202612041609.jpg?v=1796382567', 1000, 1500, 406780, '', 'creative@mendeez.com', '2026-12-04 16:09:00+05'),
  (17, 'gid://shopify/MediaImage/47300276748397', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look17-oversized-creative-202612041608.jpg?v=1796382522', 1000, 1500, 392620, '', 'creative@mendeez.com', '2026-12-04 16:08:00+05'),
  (18, 'gid://shopify/MediaImage/47300277272685', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look18-polo-creative-202612041608.jpg?v=1796382534', 1000, 1500, 389279, '', 'creative@mendeez.com', '2026-12-04 16:08:00+05'),
  (19, 'gid://shopify/MediaImage/47300238245997', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look19-layers-creative-202612041600.jpg?v=1796382026', 1000, 1500, 438815, '', 'creative@mendeez.com', '2026-12-04 16:00:00+05'),
  (20, 'gid://shopify/MediaImage/47300244570221', 'https://cdn.shopify.com/s/files/1/0011/4992/7436/files/mdz-look20-camo-creative-202612041602.jpg?v=1796382133', 1000, 1500, 486530, '', 'creative@mendeez.com', '2026-12-04 16:02:00+05')
on conflict do nothing;


-- The product uploader: who sent a batch for approval, why it was sent back, and the size chart each product gets.
-- Until this is run the uploader says so when a sheet is checked or a batch is sent.
alter table public.app_upload_batches add column if not exists prepared_by text;
alter table public.app_upload_batches add column if not exists prepared_at timestamptz;
alter table public.app_upload_batches add column if not exists sent_back text not null default '';
alter table public.app_upload_products add column if not exists size_chart text not null default '';
