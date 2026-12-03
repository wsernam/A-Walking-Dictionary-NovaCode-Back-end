
/**
 * @file RevisionResultadosQuizRepository.js
 * @brief HU-022: consultas de resultados para el panel docente.
 */

import { pool } from '../config/db.js';

export const RevisionResultadosQuizRepository = {
  /**
   * @brief Quiz con el nombre de su curso y su docente (para la regla de acceso del servicio).
   * @param {number} quizId - Id del quiz.
   * @return {Promise<Object|null>} id_quiz, titulo, curso_id, nombre_curso y docente_id, o null
   * si el quiz no existe.
   */
  async obtenerQuiz(quizId) {
    const { rows } = await pool.query(
      `SELECT q.id_quiz, q.titulo, q.curso_id,
              c.nombre AS nombre_curso, c.docente_id
       FROM quiz q
       JOIN curso c ON c.id_curso = q.curso_id
       WHERE q.id_quiz = $1`,
      [quizId]
    );

    return rows[0] ?? null;
  },

  /**
   * @brief Un renglón por cada estudiante inscrito en el curso, con su resultado del quiz si lo
   * presentó (las columnas del resultado llegan en null si no lo presentó). Orden por nombre.
   * @param {number} quizId - Id del quiz.
   * @param {number} cursoId - Curso del quiz.
   * @return {Promise<Object[]>} estudiante_id, estudiante, id_resultado, puntajes, calificacion,
   * tiempo_empleado_seg y fecha_envio.
   */
  async listarResultados(quizId, cursoId) {
    const { rows } = await pool.query(
      `SELECT
         u.id_usuario AS estudiante_id,
         u.nombre_completo AS estudiante,
         r.id_resultado,
         r.puntaje_obtenido,
         r.puntaje_maximo,
         r.calificacion,
         r.tiempo_empleado_seg,
         r.fecha_envio
       FROM inscripcion i
       JOIN usuario u ON u.id_usuario = i.estudiante_id
       LEFT JOIN resultado_quiz r
         ON r.estudiante_id = i.estudiante_id
         AND r.quiz_id = $1
       WHERE i.curso_id = $2
       ORDER BY u.nombre_completo ASC`,
      [quizId, cursoId]
    );

    return rows;
  },

  /**
   * @brief Por cada pregunta del quiz, cuántas respuestas recibió y cuántas fueron incorrectas,
   * en el orden de las preguntas.
   * @param {number} quizId - Id del quiz.
   * @return {Promise<Object[]>} id_pregunta, enunciado, total_respuestas y
   * respuestas_incorrectas.
   */
  async obtenerDificultadPreguntas(quizId) {
    const { rows } = await pool.query(
      `SELECT
         p.id_pregunta,
         p.enunciado,
         COUNT(rp.id_respuesta)::int AS total_respuestas,
         COUNT(rp.id_respuesta)
           FILTER (WHERE rp.es_correcta = false)::int
           AS respuestas_incorrectas
       FROM pregunta_quiz p
       LEFT JOIN respuesta_quiz rp
         ON rp.pregunta_id = p.id_pregunta
       LEFT JOIN resultado_quiz r
         ON r.id_resultado = rp.resultado_id
       WHERE p.quiz_id = $1
       GROUP BY p.id_pregunta, p.enunciado, p.orden
       ORDER BY p.orden ASC, p.id_pregunta ASC`,
      [quizId]
    );

    return rows;
  },
};
