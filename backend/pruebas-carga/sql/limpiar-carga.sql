-- sql/limpiar-carga.sql
-- Borra lo que dejan las pruebas de carga en la base LOCAL: quices de carga (con sus preguntas y
-- resultados) y los 60 estudiantes de carga. No toca el seed original.
BEGIN;
DELETE FROM respuesta_quiz WHERE resultado_id IN (
  SELECT id_resultado FROM resultado_quiz WHERE estudiante_id BETWEEN 1001 AND 1060
     OR quiz_id IN (SELECT id_quiz FROM quiz WHERE titulo ~ '^(Quiz de carga|Pico de apertura|Estrés|DoS local) '));
DELETE FROM resultado_quiz WHERE estudiante_id BETWEEN 1001 AND 1060
   OR quiz_id IN (SELECT id_quiz FROM quiz WHERE titulo ~ '^(Quiz de carga|Pico de apertura|Estrés|DoS local) ');
DELETE FROM pregunta_quiz WHERE quiz_id IN (SELECT id_quiz FROM quiz WHERE titulo ~ '^(Quiz de carga|Pico de apertura|Estrés|DoS local) ');
DELETE FROM quiz_mazo WHERE quiz_id IN (SELECT id_quiz FROM quiz WHERE titulo ~ '^(Quiz de carga|Pico de apertura|Estrés|DoS local) ');
DELETE FROM quiz WHERE titulo ~ '^(Quiz de carga|Pico de apertura|Estrés|DoS local) ';
DELETE FROM progreso_estudio WHERE inscripcion_id BETWEEN 1001 AND 1060;
DELETE FROM inscripcion WHERE id_inscripcion BETWEEN 1001 AND 1060;
DELETE FROM usuario WHERE id_usuario BETWEEN 1001 AND 1060;
COMMIT;
