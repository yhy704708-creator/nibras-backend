-- Second intruder row created in the seconds before the fix reached production.
DELETE FROM platform_admins WHERE id IN ('pwn', 'pwn2') OR username IN ('pwned', 'pwned2');
