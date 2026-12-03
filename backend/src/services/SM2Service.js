/**
 * @file SM2Service.js
 * @brief HU-010: Repaso con repetición espaciada (algoritmo SM-2).
 *
 * Se encarga únicamente de calcular el nuevo estado de repetición de una tarjeta a partir de la
 * valoración del estudiante; guardar el resultado en la tabla progreso_estudio lo hace
 * EstudioService. Endpoint relacionado: POST /api/v1/study/review-session/review.
 *
 * Valoraciones y su calidad SM-2 (0-5): Repetir = 1, Difícil = 3, Buena = 4, Fácil = 5.
 */

/** @brief Valoraciones que acepta el repaso (CA-10.2), tal como las envía el frontend. */
const VALORACIONES = {
  REPETIR: 'Repetir',
  DIFICIL: 'Difícil',
  BUENA: 'Buena',
  FACIL: 'Fácil',
};

/**
 * @brief Convierte la valoración del estudiante en la calidad de respuesta de SM-2 (0-5).
 * @param {string} valoracion - "Repetir", "Difícil", "Buena" o "Fácil".
 * @return {number} 1, 3, 4 o 5.
 * @throws {Error} status 400 STUDY_INVALID_RATING si la valoración no es una de las cuatro.
 */
function obtenerCalidad(valoracion) {
  switch (valoracion) {
    case VALORACIONES.REPETIR:
      return 1;

    case VALORACIONES.DIFICIL:
      return 3;

    case VALORACIONES.BUENA:
      return 4;

    case VALORACIONES.FACIL:
      return 5;

    default: {
      const error = new Error(
        'Valoración inválida. Valores permitidos: Repetir, Difícil, Buena, Fácil'
      );
      error.status = 400;
      error.code = 'STUDY_INVALID_RATING';
      throw error;
    }
  }
}

/**
 * @brief Fórmula de SM-2 para el factor de facilidad:
 * EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)), con un mínimo de 1.3.
 * @param {number|null} factorActual - Factor guardado (2.5 si la tarjeta es nueva).
 * @param {number} calidad - Calidad de la respuesta (q), de obtenerCalidad().
 * @return {number} El factor nuevo, redondeado a 2 decimales.
 */
function calcularFactorFacilidad(factorActual, calidad) {
  const factor = Number(factorActual) || 2.5;

  const nuevoFactor =
    factor +
    (0.1 - (5 - calidad) * (0.08 + (5 - calidad) * 0.02));

  return Math.max(1.3, Number(nuevoFactor.toFixed(2)));
}

export const SM2Service = {
  /**
   * @brief CA-10.2: calcula el nuevo progreso de una tarjeta según SM-2.
   *
   * "Repetir" reinicia el ciclo (repeticiones 0, intervalo 1 día). Con las demás valoraciones el
   * intervalo es 1 día la primera vez, 6 la segunda y después el anterior por el factor.
   *
   * @param {Object} datos
   * @param {number|null} datos.factor_facilidad
   * @param {number|null} datos.intervalo_dias
   * @param {number|null} datos.repeticiones
   * @param {string} datos.valoracion
   * @returns {{
   *   factor_facilidad: number,
   *   intervalo_dias: number,
   *   repeticiones: number
   * }}
   */
  calcular(datos) {
    const {
      factor_facilidad,
      intervalo_dias,
      repeticiones,
      valoracion,
    } = datos;

    const calidad = obtenerCalidad(valoracion);

    let factor = Number(factor_facilidad) || 2.5;
    let intervalo = Number(intervalo_dias) || 0;
    let reps = Number(repeticiones) || 0;

    factor = calcularFactorFacilidad(factor, calidad);

    // Repetir: la tarjeta vuelve a comenzar su ciclo.
    if (calidad < 3) {
      reps = 0;
      intervalo = 1;
    } else {
      reps += 1;

      if (reps === 1) {
        intervalo = 1;
      } else if (reps === 2) {
        intervalo = 6;
      } else {
        intervalo = Math.round(intervalo * factor);
      }
    }

    return {
      factor_facilidad: factor,
      intervalo_dias: intervalo,
      repeticiones: reps,
    };
  },
};