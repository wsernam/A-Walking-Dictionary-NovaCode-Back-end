/**
 * @file preguntasQuiz.js
 * @brief HU-3.1 (CA-3.1.2) y HU-3.2: armado de las preguntas de opción múltiple de un quiz y
 * recorte de la clave de respuesta para el estudiante. Extraído de QuizService.js sin cambiar
 * el comportamiento.
 */

import { randomInt } from 'node:crypto';

/**
 * @brief Recorta una pregunta para el estudiante: sin `respuesta_correcta` ni `tarjeta_id` (con
 * la tarjeta se podría consultar la traducción).
 * @param {import('../../models/PreguntaQuiz.js').PreguntaQuiz} pregunta - Pregunta completa.
 * @return {Object} { id_pregunta, tipo_pregunta, enunciado, opcion_a..d, orden }.
 */
export function sinClaveDeRespuesta({ id_pregunta, tipo_pregunta, enunciado, opcion_a, opcion_b, opcion_c, opcion_d, orden }) {
  return { id_pregunta, tipo_pregunta, enunciado, opcion_a, opcion_b, opcion_c, opcion_d, orden };
}

/**
 * @brief Baraja un arreglo sin mutar el original (algoritmo Fisher-Yates).
 * @param {Array} arreglo - Arreglo a barajar.
 * @return {Array} Copia nueva de `arreglo` en orden aleatorio.
 */
export function barajar(arreglo) {
  const copia = [...arreglo];
  for (let i = copia.length - 1; i > 0; i -= 1) {
    // Auditoría OWASP H-11: aleatoriedad criptográfica (node:crypto) en lugar de Math.random.
    const j = randomInt(i + 1);
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

/**
 * @brief Normaliza una traducción para compararla sin distinguir mayúsculas ni espacios sobrantes.
 * @param {string} texto - Traducción a normalizar.
 * @return {string} Texto en minúsculas y sin espacios al inicio ni al final.
 */
export function normalizar(texto) {
  return String(texto).trim().toLowerCase();
}

/**
 * @brief Construye una pregunta de opción múltiple para una tarjeta, con distractores
 * aleatorios tomados del resto del pool de tarjetas aprobadas (CA-3.1.2), sin repetir opciones.
 * @param {import('../../models/Tarjeta.js').Tarjeta} tarjetaObjetivo - Tarjeta sobre la que se
 * pregunta; su traducción es la respuesta correcta.
 * @param {import('../../models/Tarjeta.js').Tarjeta[]} poolCompleto - Todas las tarjetas
 * aprobadas del rango del quiz, de donde se toman los distractores.
 * @param {number} orden - Posición de esta pregunta dentro del quiz (1-indexado).
 * @return {Object} Datos listos para PreguntaQuizRepository.crear() (sin quiz_id, que lo
 * agrega quien llama): { tarjeta_id, tipo_pregunta, enunciado, opcion_a..d,
 * respuesta_correcta, orden }.
 */
export function construirPregunta(tarjetaObjetivo, poolCompleto, orden) {
  // CA-3.1.2 "sin repetir opciones": se descartan traducciones iguales a la correcta y también
  // iguales entre sí (dos tarjetas distintas pueden compartir traducción).
  const vistas = new Set([normalizar(tarjetaObjetivo.traduccion)]);
  const distractores = [];
  for (const candidata of barajar(poolCompleto)) {
    if (distractores.length === 3) break;
    const clave = normalizar(candidata.traduccion);
    if (candidata.id_tarjeta === tarjetaObjetivo.id_tarjeta || vistas.has(clave)) continue;
    vistas.add(clave);
    distractores.push(candidata);
  }

  const opciones = barajar([tarjetaObjetivo.traduccion, ...distractores.map((t) => t.traduccion)]);
  const [opcion_a = null, opcion_b = null, opcion_c = null, opcion_d = null] = opciones;

  return {
    tarjeta_id: tarjetaObjetivo.id_tarjeta,
    tipo_pregunta: 'seleccion_multiple',
    enunciado: `¿Cuál es la traducción correcta de "${tarjetaObjetivo.palabra}"?`,
    opcion_a,
    opcion_b,
    opcion_c,
    opcion_d,
    respuesta_correcta: tarjetaObjetivo.traduccion,
    orden,
  };
}
