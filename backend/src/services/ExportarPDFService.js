/**
 * @file ExportarPDFService.js
 * @brief HU-3.3: generación de PDF maquetado del mazo (lista de términos) y del quiz (hoja de
 * preguntas + hoja de respuestas separada), para poder fotocopiar el material sin conectividad.
 *
 * Endpoints relacionados: GET /api/v1/decks/:id/export-pdf, GET /api/v1/quizzes/:id/export-pdf
 * Almacenamiento: lee de tarjeta/etiqueta_contexto (mazo) y de pregunta_quiz (quiz); no
 * requiere tabla propia. El PDF se arma en memoria y se devuelve como bytes: no se guarda en
 * disco.
 *
 * @note DISEÑO (CA-3.3.3): usa los colores de la app (azul marino del rol docente y rojo
 * Unicauca) solo como acentos —títulos, números, líneas y etiquetas— y no como rellenos grandes,
 * para que el documento siga siendo legible y económico al fotocopiarlo en blanco y negro.
 *
 * @note ALCANCE (supuestos pendientes de validar, no documentados literalmente en el backlog):
 * - El backlog no aclara si el PDF de mazo debe incluir TODAS las tarjetas o solo las
 *   aprobadas. Se exportan únicamente las "revisado_docente" (las mismas que se usan para
 *   generar el quiz), porque son las que la docente ya validó como correctas para repartir en
 *   clase.
 * - CA-3.3.2 pide exportar el QUIZ con hoja de respuestas, pero el backlog solo documenta
 *   GET /api/v1/decks/:id/export-pdf (mazos). Se agregó GET /api/v1/quizzes/:id/export-pdf,
 *   análogo, como endpoint adicional aprobado por el equipo (D-06).
 * - Limitación conocida: se usan las fuentes estándar de pdf-lib (Helvetica / Times), con
 *   codificación WinAnsi (Windows-1252). Cubre español/inglés normal (incluye ñ, tildes, ¿, ¡),
 *   pero un carácter fuera de ese rango (emoji, IPA, alfabetos no latinos) haría fallar la
 *   exportación con un error; corregirlo implicaría incrustar una fuente TrueType propia
 *   (dependencia `fontkit` no pedida), así que se deja como mejora futura.
 */

import { PDFDocument } from 'pdf-lib';
import { MazoRepository } from '../repositories/MazoRepository.js';
import { TarjetaRepository } from '../repositories/TarjetaRepository.js';
import { EtiquetaContextoRepository } from '../repositories/EtiquetaContextoRepository.js';
import { QuizRepository } from '../repositories/QuizRepository.js';
import { PreguntaQuizRepository } from '../repositories/PreguntaQuizRepository.js';
import { errorApi } from '../utils/codigosError.js';
import {
  ANCHO_PAGINA,
  ANCHO_UTIL,
  COLORES,
  LIMITE_INFERIOR,
  MARGEN,
  cargarFuentes,
  crearMaquetador,
  dibujarEncabezado,
  dibujarPies,
  partirEnLineas,
} from '../utils/maquetadoPdf.js';
import { LETRAS, bloquePregunta, bloqueTarjeta } from './exportarPdf/bloquesPdf.js';

// Los helpers de maquetado viven en utils/maquetadoPdf.js; se re-exportan aquí para que los
// servicios de reportes y utils/tablasPdf.js que los importan desde este archivo no cambien.
export {
  ANCHO_PAGINA,
  ALTO_PAGINA,
  ANCHO_UTIL,
  COLORES,
  LIMITE_INFERIOR,
  MARGEN,
  cargarFuentes,
  crearMaquetador,
  dibujarEncabezado,
  dibujarEtiqueta,
  dibujarPies,
  partirEnLineas,
} from '../utils/maquetadoPdf.js';

/**
 * @brief Crea un Error con un código HTTP adjunto, para que el controlador que atrapa la
 * excepción sepa con qué status responder (mismo patrón que QuizService.js).
 * @param {number} status - Código HTTP a usar en la respuesta (404, ...).
 * @param {string} code - Código fijo en inglés (ver docs/codigos-error.md).
 * @param {string} message - Mensaje de error legible para el cliente.
 * @return {Error} Error con las propiedades adicionales `status` y `code`.
 */
function error(status, code, message) {
  return errorApi(status, code, message);
}

export const ExportarPDFService = {
  /**
   * @brief CA-3.3.1: genera el PDF de un mazo con término, traducción, definición, ejemplo y
   * contexto (registro / variante regional) de cada tarjeta aprobada, listo para fotocopiar
   * (CA-3.3.3: márgenes académicos, tipografía legible, estructura limpia).
   * @param {number} id_mazo - Id del mazo a exportar.
   * @return {Promise<Uint8Array>} Bytes del PDF generado.
   * @throws {Error} status 404 si el mazo no existe.
   */
  async generarPdfMazo(id_mazo) {
    const mazo = await MazoRepository.obtenerPorId(id_mazo);
    if (!mazo) {
      throw error(404, 'DECK_NOT_FOUND', 'Mazo no encontrado');
    }

    const tarjetas = await TarjetaRepository.listarAprobadasPorMazos([id_mazo]);

    const doc = await PDFDocument.create();
    const fuentes = await cargarFuentes(doc);
    const m = crearMaquetador(doc, fuentes, `${mazo.nombre_lectura} · Semana ${mazo.semana}`);

    const insignias = [];
    if (mazo.variante_regional_predeterminada) {
      insignias.push({ texto: mazo.variante_regional_predeterminada, fondo: COLORES.azulSuave, color: COLORES.azul });
    }
    insignias.push({
      texto: `${tarjetas.length} ${tarjetas.length === 1 ? 'término' : 'términos'}`,
      fondo: COLORES.rojoSuave,
      color: COLORES.rojo,
    });
    dibujarEncabezado(m, fuentes, {
      etiqueta: `SEMANA ${mazo.semana} · MAZO DE VOCABULARIO`,
      titulo: mazo.nombre_lectura,
      subtitulo: mazo.autor,
      insignias,
    });

    if (tarjetas.length === 0) {
      m.pagina.drawRectangle({ x: MARGEN, y: m.y - 40, width: ANCHO_UTIL, height: 40, color: COLORES.fondo });
      m.pagina.drawText('Este mazo todavía no tiene tarjetas revisado_docente para exportar.', {
        x: MARGEN + 14, y: m.y - 24, size: 10, font: fuentes.cursiva, color: COLORES.gris,
      });
    }

    for (const [indice, tarjeta] of tarjetas.entries()) {
      const etiquetas = await EtiquetaContextoRepository.listarPorTarjeta(tarjeta.id_tarjeta);
      const datos = {
        numero: indice + 1,
        tarjeta,
        registro: etiquetas.find((e) => e.tipo === 'registro')?.valor,
        variante: etiquetas.find((e) => e.tipo === 'variante_regional')?.valor,
        fuentes,
      };
      m.asegurarEspacio(bloqueTarjeta(null, m.y, datos));
      m.bajar(bloqueTarjeta(m.pagina, m.y, datos));
    }

    dibujarPies(doc, fuentes);
    return doc.save();
  },

  /**
   * @brief CA-3.3.2: genera el PDF del quiz con una hoja de preguntas de opción múltiple y, en
   * página(s) separadas, la hoja de respuestas correctas — listo para fotocopiar (CA-3.3.3).
   * @param {number} id_quiz - Id del quiz a exportar.
   * @return {Promise<Uint8Array>} Bytes del PDF generado.
   * @throws {Error} status 404 si el quiz no existe o si todavía no tiene preguntas generadas
   * (ver QuizService.generar).
   */
  async generarPdfQuiz(id_quiz) {
    const quiz = await QuizRepository.obtenerPorId(id_quiz);
    if (!quiz) {
      throw error(404, 'QUIZ_NOT_FOUND', 'Quiz no encontrado');
    }

    const preguntas = await PreguntaQuizRepository.listarPorQuiz(id_quiz);
    if (preguntas.length === 0) {
      throw error(404, 'QUIZ_NO_QUESTIONS', 'El quiz no tiene preguntas generadas todavía');
    }

    const doc = await PDFDocument.create();
    const fuentes = await cargarFuentes(doc);
    const m = crearMaquetador(doc, fuentes, quiz.titulo);

    const insignias = [{ texto: `${preguntas.length} preguntas`, fondo: COLORES.azulSuave, color: COLORES.azul }];
    if (quiz.semana_corte) {
      insignias.push({ texto: `Hasta la semana ${quiz.semana_corte}`, fondo: COLORES.rojoSuave, color: COLORES.rojo });
    }
    dibujarEncabezado(m, fuentes, {
      etiqueta: 'QUIZ ACUMULATIVO',
      titulo: quiz.titulo,
      subtitulo: `Tiempo límite: ${quiz.tiempo_limite_min} minutos`,
      insignias,
    });

    // Recuadro de datos del estudiante.
    const p = m.pagina;
    const altoDatos = 56;
    p.drawRectangle({
      x: MARGEN, y: m.y - altoDatos, width: ANCHO_UTIL, height: altoDatos,
      borderColor: COLORES.linea, borderWidth: 0.8,
    });
    // Dibuja una etiqueta ("Nombre:", "Código:"...) con una línea para escribir a mano.
    const campo = (etiqueta, x, y, ancho) => {
      p.drawText(etiqueta, { x, y, size: 9, font: fuentes.negrita, color: COLORES.gris });
      const inicio = x + fuentes.negrita.widthOfTextAtSize(etiqueta, 9) + 6;
      p.drawLine({ start: { x: inicio, y: y - 2 }, end: { x: x + ancho, y: y - 2 }, thickness: 0.6, color: COLORES.gris });
    };
    campo('Nombre:', MARGEN + 12, m.y - 21, ANCHO_UTIL - 24);
    const tercio = (ANCHO_UTIL - 24) / 3;
    campo('Código:', MARGEN + 12, m.y - 43, tercio - 12);
    campo('Fecha:', MARGEN + 12 + tercio, m.y - 43, tercio - 12);
    campo('Nota:', MARGEN + 12 + tercio * 2, m.y - 43, tercio);
    m.bajar(altoDatos + 14);
    p.drawText('Marca con una X la letra de la opción correcta.', {
      x: MARGEN, y: m.y, size: 9, font: fuentes.cursiva, color: COLORES.gris,
    });
    m.bajar(22);

    preguntas.forEach((pregunta, indice) => {
      const datos = { numero: indice + 1, pregunta, fuentes };
      m.asegurarEspacio(bloquePregunta(null, m.y, datos));
      m.bajar(bloquePregunta(m.pagina, m.y, datos));
    });

    // CA-3.3.2: hoja de respuestas en página(s) separadas de la hoja de preguntas.
    m.paginaLimpia();
    dibujarEncabezado(m, fuentes, {
      etiqueta: 'HOJA DE RESPUESTAS · SOLO DOCENTE',
      titulo: quiz.titulo,
      subtitulo: 'Clave de corrección',
      insignias: [{ texto: `${preguntas.length} preguntas`, fondo: COLORES.azulSuave, color: COLORES.azul }],
    });

    const columnas = { numero: MARGEN + 12, letra: MARGEN + 64, texto: MARGEN + 132 };
    // Cabecera azul de la tabla de respuestas; se repite en cada página nueva.
    const encabezadoTabla = () => {
      m.pagina.drawRectangle({ x: MARGEN, y: m.y - 22, width: ANCHO_UTIL, height: 22, color: COLORES.azul });
      [['#', columnas.numero], ['Opción', columnas.letra], ['Respuesta correcta', columnas.texto]].forEach(([t, x]) => {
        m.pagina.drawText(t, { x, y: m.y - 15, size: 9, font: fuentes.negrita, color: COLORES.blanco });
      });
      m.bajar(22);
    };
    encabezadoTabla();

    preguntas.forEach((pregunta, indice) => {
      if (m.y - 20 < LIMITE_INFERIOR) {
        m.nuevaPagina();
        encabezadoTabla();
      }
      const opciones = [pregunta.opcion_a, pregunta.opcion_b, pregunta.opcion_c, pregunta.opcion_d];
      const letra = LETRAS[opciones.findIndex((o) => o === pregunta.respuesta_correcta)] || '—';
      const fila = m.pagina;
      if (indice % 2 === 1) {
        fila.drawRectangle({ x: MARGEN, y: m.y - 20, width: ANCHO_UTIL, height: 20, color: COLORES.fondo });
      }
      fila.drawText(String(indice + 1), { x: columnas.numero, y: m.y - 14, size: 9.5, font: fuentes.texto, color: COLORES.gris });
      fila.drawText(letra, { x: columnas.letra + 10, y: m.y - 14, size: 11, font: fuentes.negrita, color: COLORES.rojo });
      const [textoCorrecto] = partirEnLineas(pregunta.respuesta_correcta, fuentes.texto, 10, ANCHO_PAGINA - MARGEN - columnas.texto - 8);
      fila.drawText(textoCorrecto, { x: columnas.texto, y: m.y - 14, size: 10, font: fuentes.texto, color: COLORES.texto });
      m.bajar(20);
    });
    m.pagina.drawLine({ start: { x: MARGEN, y: m.y }, end: { x: ANCHO_PAGINA - MARGEN, y: m.y }, thickness: 0.8, color: COLORES.azul });

    dibujarPies(doc, fuentes);
    return doc.save();
  },
};
