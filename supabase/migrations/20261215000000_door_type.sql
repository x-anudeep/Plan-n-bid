-- Windows & Doors (front-end prototypes, 2026-12-15): doors become a project type.
-- Alone in its file: a new enum value can't be used in the transaction that adds it.
alter type public.project_type add value if not exists 'door' after 'window';
