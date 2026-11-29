/**
 * @file calificacionQuiz.js
 * @brief HU-3.2 (CA-3.2.1, CA-3.2.2): calificación de un envío y control del tiempo límite.
 * Extraído de QuizService.js sin cambiar el comportamiento.
 */

import { errorApi } from '../../utils/codigosError.js';

/** @brief Margen (ms) que se tolera al recibir un envío tras vencer el tiempo/cierre (latencia). */
export const MARGEN_ENVIO_MS = 30 * 1000;

/**
 * @brief CA-3.2.1 y CA-3.2.2: califica las respuestas del estudiante contra las preguntas del quiz.
 * Las preguntas sin respuesta (ausentes o null) cuentan como incorrectas.
 * @param {import('../../models/PreguntaQuiz.js').PreguntaQuiz[]} preguntas - Preguntas del quiz.
 * @param {Array<{pregunta_id:number, respuesta_estudiante:?string}>} respuestas - Respuestas enviadas.
 * @return {{detalle:Object[], puntaje_obtenido:number, puntaje_maximo:number, calificacion:number}}
 * Desglose por pregunta y puntajes; `calificacion` en escala 0-5.
 */
export function calificar(preguntas, respuestas) {
  // CA-3.2.1: el temporizador vive en el frontend; aquí simplemente se califica lo que haya
  // llegado (las preguntas sin respuesta contestada a tiempo cuentan como incorrectas).
  let aciertos = 0;
  const detalle = preguntas.map((pregunta) => {
    const respuestaCliente = respuestas.find((r) => Number(r.pregunta_id) === pregunta.id_pregunta);
    const respuesta_estudiante = respuestaCliente?.respuesta_estudiante ?? null;
    const es_correcta = respuesta_estudiante !== null && respuesta_estudiante === pregunta.respuesta_correcta;
    if (es_correcta) aciertos += 1;
    return { pregunta_id: pregunta.id_pregunta, respuesta_estudiante, es_correcta };
  });

  const puntaje_maximo = preguntas.length;
  const puntaje_obtenido = aciertos;
  // NOTA (supuesto pendiente de validar con la docente): el backlog no especifica la escala
  // de "calificacion". Se usa 0.0-5.0 (convención académica colombiana estándar) hasta que se
  // confirme otra escala.
  const calificacion = Number(((puntaje_obtenido / puntaje_maximo) * 5).toFixed(2));

  return { detalle, puntaje_obtenido, puntaje_maximo, calificacion };
}

/**
 * @brief CA-3.2.1: calcula la fecha de inicio y el tiempo empleado del envío, y rechaza el envío
 * que exceda el tiempo límite del quiz más el margen de red.
 * @param {import('../../models/Quiz.js').Quiz} quiz - Quiz que se está respondiendo.
 * @param {Date} fecha_envio - Momento en que llegó el envío.
 * @param {string} [fecha_inicio] - Momento en que el estudiante empezó (informado por el cliente).
 * @param {number} [tiempo_empleado_seg] - Segundos que tardó (informado por el cliente).
 * @return {{fecha_inicio:Date, tiempo_empleado_seg:?number}} Valores a guardar en resultado_quiz.
 * @throws {Error} status 400 `QUIZ_TIME_EXPIRED` si se superó el tiempo límite más el margen.
 */
export function calcularTiempos(quiz, fecha_envio, fecha_inicio, tiempo_empleado_seg) {
  const fecha_inicio_final = fecha_inicio
    ? new Date(fecha_inicio)
    : new Date(fecha_envio.getTime() - (Number(tiempo_empleado_seg) || 0) * 1000);

  // CA-3.2.1: control de tiempo del lado del servidor. Si el quiz tiene tiempo límite y el
  // cliente informa cuándo empezó (fecha_inicio) o cuánto tardó (tiempo_empleado_seg), se
  // rechaza el envío que exceda el límite más el margen de red. Un envío dentro del margen
  // (el autoenvío al agotarse el tiempo) se califica con lo contestado hasta el momento.
  // Limitación: fecha_inicio / tiempo_empleado_seg los informa el cliente; sin un registro de
  // inicio en servidor (el backlog solo documenta POST /quizzes/:id/submit) no se pueden
  // verificar de forma inviolable. Supuesto pendiente de validar con el equipo.
  let tiempoEmpleadoFinal = tiempo_empleado_seg ?? null;
  if (quiz.tiempo_limite_min && (fecha_inicio || tiempo_empleado_seg != null)) {
    const limiteMs = quiz.tiempo_limite_min * 60 * 1000;
    const transcurridoMs = fecha_envio.getTime() - fecha_inicio_final.getTime();
    if (transcurridoMs > limiteMs + MARGEN_ENVIO_MS) {
      throw errorApi(400, 'QUIZ_TIME_EXPIRED', `Se agotó el tiempo límite de ${quiz.tiempo_limite_min} minutos; el envío fue rechazado`);
    }
    tiempoEmpleadoFinal = Math.min(Math.round(transcurridoMs / 1000), quiz.tiempo_limite_min * 60);
  }

  return { fecha_inicio: fecha_inicio_final, tiempo_empleado_seg: tiempoEmpleadoFinal };
}
