-- ROLLBACK de migracion_dimensionador_4.sql (solo quita la funcion nueva; no toca datos)
drop function if exists public.historial_entregadas_dimensionador(integer);
