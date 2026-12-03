-- sql/seed-carga.sql
-- 60 estudiantes de carga inscritos en el curso 1, con ids fijos para que k6 firme sus JWT sin
-- consultar la base: usuario 1001..1060 y inscripción con el MISMO id (1001..1060).
-- Ejecutar SOLO en la base LOCAL, después de init.sql + seed.sql (necesita el curso 1 y la
-- docente Ana, id 1, y el mazo 1 con tarjetas aprobadas).
--   psql "$DATABASE_URL" -f pruebas-carga/sql/seed-carga.sql
-- Es repetible: ON CONFLICT DO NOTHING.

INSERT INTO usuario (id_usuario, nombre_completo, email, password_hash, rol, nivel_ingles, activo)
SELECT 1000 + n,
       'Estudiante Carga ' || lpad(n::text, 2, '0'),
       'carga' || lpad(n::text, 2, '0') || '@carga.local',
       'hash_temporal', 'estudiante', 'B1', true
FROM generate_series(1, 60) AS n
ON CONFLICT DO NOTHING;

INSERT INTO inscripcion (id_inscripcion, curso_id, estudiante_id, fecha_inscripcion, estado)
SELECT 1000 + n, 1, 1000 + n, CURRENT_DATE, 'activa'
FROM generate_series(1, 60) AS n
ON CONFLICT DO NOTHING;

-- Los ids se insertaron a mano: se adelantan las secuencias para que los INSERT normales
-- (p. ej. registrarse) no choquen con 1001..1060.
SELECT setval(pg_get_serial_sequence('usuario', 'id_usuario'), GREATEST((SELECT MAX(id_usuario) FROM usuario), 1));
SELECT setval(pg_get_serial_sequence('inscripcion', 'id_inscripcion'), GREATEST((SELECT MAX(id_inscripcion) FROM inscripcion), 1));
