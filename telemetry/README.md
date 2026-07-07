The local dev server writes telemetry to `telemetry/runs.db`.
Example query: `sqlite3 telemetry/runs.db "SELECT id, last_day, ending FROM runs ORDER BY updated_at DESC LIMIT 5"`.
The database is ignored by git and safe to delete between runs.
