-- ROLLBACK de migracion_proteger_administracion.sql (solo quita el disparador y su funcion; no toca datos)
drop trigger if exists trg_proteger_administracion on public.profiles;
drop function if exists public.proteger_cuentas_administracion();
