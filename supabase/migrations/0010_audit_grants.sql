-- Let the server (service_role) write the audit trail that 0007 and 0008 attach to every new table.
-- APPLIED to the live database. Checked 2026-12-04: the service role can insert into audit.changes and use the audit schema.
--
-- Found when importing the ops tables (scripts/import-ops.mjs): every insert into a 0008 table fired
-- audit.log_change, and the insert failed with "permission denied for schema audit". The trigger runs as the
-- caller, so the caller needs rights on the audit schema and on audit.changes. Only the insert is granted;
-- the audit trail is not readable through the REST API.

grant usage on schema audit to service_role;
grant insert on audit.changes to service_role;
grant usage, select on all sequences in schema audit to service_role;
