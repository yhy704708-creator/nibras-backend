-- A signed-in student was able to insert an admin row through /api/db.
-- The hole is closed in the application; this removes the row that was created.
DELETE FROM platform_admins WHERE id = 'pwn' OR username = 'pwned';
