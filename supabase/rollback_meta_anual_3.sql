-- ROLLBACK de migracion_meta_anual_3.sql (solo quita la funcion nueva; no toca datos)
drop function if exists public.meta_avance_porcentaje();
