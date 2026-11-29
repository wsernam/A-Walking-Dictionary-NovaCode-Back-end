/**
 * @file validacionQuiz.js
 * @brief HU-3.1 y HU-3.2: validaciones de QuizService (datos de generación, inscripción del
 * estudiante y error de reintento). Extraído de QuizService.js sin cambiar el comportamiento.
 */

import { InscripcionRepository } from '../../repositories/InscripcionRepository.js';
import { RespuestaQuizRepository } from '../../repositories/RespuestaQuizRepository.js';
import { errorApi } from '../../utils/codigosError.js';
import { ID_MAXIMO } from '../../utils/validacion.js';

/** @brief Máximo de caracteres de quiz.titulo (columna VARCHAR(200)). */
const MAX_TITULO = 200;

/**
 * @brief Indica si un valor es un entero mayor o igual a 1 (acepta números o strings numéricos,
 * como llegan desde un formulario).
 * @param {*} valor - Valor a validar.
 * @return {boolean} true si `Number(valor)` es un entero >= 1.
 */
export function esEnteroPositivo(valor) {
  const n = Number(valor);
  // Tope de INT en PostgreSQL: un id mayor llegaba a la base de datos y respondía 500
  // ("out of range for type integer", fuzzing Schemathesis, rol docente).
  return valor !== '' && valor !== null && Number.isInteger(n) && n >= 1 && n <= ID_MAXIMO;
}

/**
 * @brief CA-3.1.3: valida el body de POST /quizzes/generate antes de consultar la base de datos.
 * @param {Object} datos - Mismo objeto que recibe QuizService.generar().
 * @return {void}
 * @throws {Error} status 400 si faltan campos obligatorios, si las fechas no son válidas, si
 * curso_id/mazo_ids/tiempo_limite_min/cantidad_preguntas no son enteros >= 1, si fecha_cierre no
 * es posterior a fecha_apertura, si la ventana entre apertura y cierre es menor que
 * tiempo_limite_min o si titulo supera 200 caracteres.
 */
export function validarDatosGeneracion(datos) {
  const {
    curso_id,
    titulo,
    mazo_ids,
    fecha_apertura,
    fecha_cierre,
    tiempo_limite_min,
    cantidad_preguntas,
  } = datos;

  const camposFaltantes = [];
  if (!curso_id) camposFaltantes.push('curso_id');
  if (!titulo) camposFaltantes.push('titulo');
  if (!Array.isArray(mazo_ids) || mazo_ids.length === 0) camposFaltantes.push('mazo_ids');
  if (!fecha_apertura) camposFaltantes.push('fecha_apertura');
  if (!fecha_cierre) camposFaltantes.push('fecha_cierre');
  if (!tiempo_limite_min) camposFaltantes.push('tiempo_limite_min');
  if (camposFaltantes.length > 0) {
    throw errorApi(400, 'REQUIRED_FIELDS_MISSING', `Los siguientes campos son obligatorios: ${camposFaltantes.join(', ')}`);
  }

  if (!esEnteroPositivo(curso_id)) {
    throw errorApi(400, 'INVALID_ID', 'curso_id debe ser un número entero mayor o igual a 1');
  }
  if (String(titulo).length > MAX_TITULO) {
    throw errorApi(400, 'QUIZ_INVALID_TITLE', `titulo debe tener máximo ${MAX_TITULO} caracteres`);
  }
  if (Number.isNaN(new Date(fecha_apertura).getTime())) {
    throw errorApi(400, 'QUIZ_INVALID_DATES', 'fecha_apertura no es una fecha válida');
  }
  if (Number.isNaN(new Date(fecha_cierre).getTime())) {
    throw errorApi(400, 'QUIZ_INVALID_DATES', 'fecha_cierre no es una fecha válida');
  }
  if (new Date(fecha_cierre) <= new Date(fecha_apertura)) {
    throw errorApi(400, 'QUIZ_INVALID_DATES', 'fecha_cierre debe ser posterior a fecha_apertura');
  }
  if (!esEnteroPositivo(tiempo_limite_min)) {
    throw errorApi(400, 'QUIZ_INVALID_TIME_LIMIT', 'tiempo_limite_min debe ser un número entero mayor o igual a 1');
  }
  // La ventana se valida después de tiempo_limite_min para comparar contra un entero válido.
  const ventanaMin = (new Date(fecha_cierre) - new Date(fecha_apertura)) / 60000;
  if (ventanaMin < Number(tiempo_limite_min)) {
    throw errorApi(
      400,
      'QUIZ_WINDOW_TOO_SHORT',
      `La ventana entre fecha_apertura y fecha_cierre (${Math.floor(ventanaMin)} min) debe ser mayor o igual a tiempo_limite_min (${tiempo_limite_min} min)`
    );
  }
  if (cantidad_preguntas !== undefined && cantidad_preguntas !== null && !esEnteroPositivo(cantidad_preguntas)) {
    throw errorApi(400, 'QUIZ_INVALID_QUESTION_COUNT', 'cantidad_preguntas debe ser un número entero mayor o igual a 1');
  }
  if (!mazo_ids.every(esEnteroPositivo)) {
    throw errorApi(400, 'QUIZ_INVALID_DECK_IDS', 'mazo_ids debe contener solo ids de mazo (enteros mayores o iguales a 1)');
  }
}

/**
 * @brief CA-3.2.3: construye el error 409 de reintento con el resumen del envío previo adjunto
 * (`err.resultado` y `err.respuestas`), que el controlador devuelve en el body.
 * @param {import('../../models/ResultadoQuiz.js').ResultadoQuiz} resultadoPrevio - Resultado ya
 * registrado para ese quiz y estudiante.
 * @return {Promise<Error>} Error con status 409 y el resumen previo.
 */
export async function errorReintento(resultadoPrevio) {
  const err = errorApi(409, 'QUIZ_ALREADY_SUBMITTED', 'Ya enviaste este quiz. No se permite un nuevo intento.');
  err.resultado = resultadoPrevio;
  err.respuestas = await RespuestaQuizRepository.listarPorResultado(resultadoPrevio.id_resultado);
  return err;
}

/**
 * @brief Verifica que el estudiante esté inscrito en el curso del quiz.
 * @param {import('../../models/Quiz.js').Quiz} quiz - Quiz que se quiere consultar o responder.
 * @param {number} estudiante_id - id_usuario del estudiante autenticado.
 * @return {Promise<void>}
 * @throws {Error} status 403 si no existe inscripción para (quiz.curso_id, estudiante_id).
 */
export async function verificarInscripcion(quiz, estudiante_id) {
  const inscripcion = await InscripcionRepository.obtenerPorCursoYEstudiante(quiz.curso_id, estudiante_id);
  if (!inscripcion) {
    throw errorApi(403, 'QUIZ_NOT_ENROLLED', 'No estás inscrito en el curso de este quiz');
  }
}
