-- App-wide settings the admin can change at runtime (Admin -> Settings). One JSON row.
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
