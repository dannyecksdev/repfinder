-- Paste into Supabase SQL editor and run

UPDATE items SET category = 'LONG SLEEVES' WHERE id IN ('a8df35b6-f67f-45fe-aa29-7b14efe70777', 'cfcee713-eacd-4a41-9282-e09b0fcc14d8', '130b8b33-85a5-4e22-ba11-5b5b1b400a50', '52203959-ba21-4913-bc91-14307afdc801', 'b3600099-7b64-459b-a8ca-4616d1ea8347');
UPDATE items SET category = 'TEES' WHERE id IN ('04f66d5a-8d0d-4141-a4d8-43d74f25fc87');
UPDATE items SET category = 'SHOES' WHERE id IN ('2b367216-5f74-4dec-8348-e31679960874', 'f3e3bb76-acda-4866-963d-3ccd82112015', '7223796f-78c2-41cd-817a-cb1af490de8b');
UPDATE items SET category = 'SLIDES' WHERE id IN ('34204d94-e7ef-4d32-bb67-6056897d9b80');
UPDATE items SET category = 'PANTS' WHERE id IN ('039006ad-a282-45c9-9268-3bf0f6b00620');

-- 11 rows will be updated
--   LONG SLEEVES   ← Peaceinwar Longsleeve
--   TEES           ← CDG Homme Plus Leopard Print Vest
--   LONG SLEEVES   ← Walter Van Beirendonck Kiss the Future Longsleeve
--   SHOES          ← Vans Old Skool 36 LX Souvenir
--   SHOES          ← Number Nine Converse
--   SHOES          ← Pearlized Vans
--   SLIDES         ← Rick Owens x Brikenstock
--   LONG SLEEVES   ← Peaceinwar Longsleeve
--   PANTS          ← Evo sweatspants
--   LONG SLEEVES   ← Forgetraven Longsleeve
--   LONG SLEEVES   ← Forgetraven Longsleeve