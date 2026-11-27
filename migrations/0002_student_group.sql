-- The frontend has always stored a student's group in students.group_id; the
-- first migration missed the column.
ALTER TABLE students ADD COLUMN group_id TEXT;
