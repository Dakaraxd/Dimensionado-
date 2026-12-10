-- ROLLBACK de migracion_dimensionador_5.sql (solo quita la funcion nueva; no toca datos)
drop function if exists public.tablero_dimensionador(date, date);
