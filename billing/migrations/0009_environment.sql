CREATE TABLE billing_environment(singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 name TEXT NOT NULL CHECK(name IN ('production','staging','local')));
-- Set the singleton separately after verifying the target database and backup.
