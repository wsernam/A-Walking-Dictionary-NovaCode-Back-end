/**
 * @file bloquesPdf.js
 * @brief HU-3.3 (CA-3.3.1, CA-3.3.2): bloques del PDF del mazo (una tarjeta) y del PDF del quiz
 * (una pregunta). Extraído de ExportarPDFService.js sin cambiar el comportamiento.
 */

import { ANCHO_PAGINA, COLORES, MARGEN, dibujarEtiqueta, dibujarNumero, partirEnLineas } from '../../utils/maquetadoPdf.js';

/** @brief Columna donde empieza el texto de cada tarjeta/pregunta, a la derecha del número. */
const X_CONTENIDO = MARGEN + 30;
const ANCHO_CONTENIDO = ANCHO_PAGINA - MARGEN - X_CONTENIDO;
export const LETRAS = ['A', 'B', 'C', 'D'];

/**
 * @brief Dibuja (o solo mide) el bloque de una tarjeta del mazo: número, palabra, traducción,
 * definición, ejemplo y etiquetas de contexto. Medir primero permite no partir una tarjeta
 * entre dos páginas.
 * @param {import('pdf-lib').PDFPage|null} p - Página donde dibujar; null para solo medir.
 * @param {number} yTop - Borde superior del bloque.
 * @param {Object} datos - { numero, tarjeta, registro, variante, fuentes }.
 * @return {number} Alto ocupado por el bloque.
 */
export function bloqueTarjeta(p, yTop, { numero, tarjeta, registro, variante, fuentes }) {
  const anchoPalabra = fuentes.titulo.widthOfTextAtSize(tarjeta.palabra, 14);
  const enLinea = anchoPalabra + 12 + fuentes.cursiva.widthOfTextAtSize(tarjeta.traduccion, 11) <= ANCHO_CONTENIDO;
  const lineasDef = partirEnLineas(tarjeta.definicion, fuentes.texto, 10, ANCHO_CONTENIDO);
  const lineasEj = tarjeta.ejemplo
    ? partirEnLineas(`“${tarjeta.ejemplo}”`, fuentes.cursiva, 9.5, ANCHO_CONTENIDO)
    : [];

  let b = yTop - 13;
  if (p) {
    dibujarNumero(p, numero, { x: MARGEN + 10, y: b + 4, fuente: fuentes.negrita });
    p.drawText(tarjeta.palabra, { x: X_CONTENIDO, y: b, size: 14, font: fuentes.titulo, color: COLORES.azul });
  }
  if (enLinea) {
    if (p) p.drawText(tarjeta.traduccion, { x: X_CONTENIDO + anchoPalabra + 12, y: b, size: 11, font: fuentes.cursiva, color: COLORES.rojo });
  } else {
    b -= 15;
    if (p) p.drawText(tarjeta.traduccion, { x: X_CONTENIDO, y: b, size: 11, font: fuentes.cursiva, color: COLORES.rojo });
  }
  b -= 16;
  for (const linea of lineasDef) {
    if (p) p.drawText(linea, { x: X_CONTENIDO, y: b, size: 10, font: fuentes.texto, color: COLORES.texto });
    b -= 13;
  }
  if (lineasEj.length) {
    b -= 1;
    for (const linea of lineasEj) {
      if (p) p.drawText(linea, { x: X_CONTENIDO, y: b, size: 9.5, font: fuentes.cursiva, color: COLORES.gris });
      b -= 12.5;
    }
  }
  if (registro || variante) {
    b -= 4;
    let x = X_CONTENIDO;
    if (p && registro) x += dibujarEtiqueta(p, registro, { x, y: b - 4, fuente: fuentes.negrita, tamano: 7.5, fondo: COLORES.rojoSuave, color: COLORES.rojo }) + 6;
    if (p && variante) dibujarEtiqueta(p, variante, { x, y: b - 4, fuente: fuentes.negrita, tamano: 7.5, fondo: COLORES.azulSuave, color: COLORES.azul });
    b -= 14;
  }
  b -= 2;
  if (p) p.drawLine({ start: { x: X_CONTENIDO, y: b }, end: { x: ANCHO_PAGINA - MARGEN, y: b }, thickness: 0.5, color: COLORES.linea });
  return yTop - b + 12;
}

/**
 * @brief Dibuja (o solo mide) una pregunta del quiz: número, enunciado y opciones con un
 * círculo para marcar la letra.
 * @param {import('pdf-lib').PDFPage|null} p - Página donde dibujar; null para solo medir.
 * @param {number} yTop - Borde superior del bloque.
 * @param {Object} datos - { numero, pregunta, fuentes }.
 * @return {number} Alto ocupado por el bloque.
 */
export function bloquePregunta(p, yTop, { numero, pregunta, fuentes }) {
  let b = yTop - 13;
  if (p) dibujarNumero(p, numero, { x: MARGEN + 10, y: b + 4, fuente: fuentes.negrita });
  for (const linea of partirEnLineas(pregunta.enunciado, fuentes.negrita, 11, ANCHO_CONTENIDO)) {
    if (p) p.drawText(linea, { x: X_CONTENIDO, y: b, size: 11, font: fuentes.negrita, color: COLORES.texto });
    b -= 14;
  }
  b -= 6;
  const opciones = [pregunta.opcion_a, pregunta.opcion_b, pregunta.opcion_c, pregunta.opcion_d];
  opciones.forEach((opcion, i) => {
    if (!opcion) return;
    const lineas = partirEnLineas(opcion, fuentes.texto, 10.5, ANCHO_CONTENIDO - 24);
    if (p) {
      p.drawCircle({ x: X_CONTENIDO + 7, y: b + 3.5, size: 7, borderColor: COLORES.azul, borderWidth: 0.9 });
      const ancho = fuentes.negrita.widthOfTextAtSize(LETRAS[i], 7.5);
      p.drawText(LETRAS[i], { x: X_CONTENIDO + 7 - ancho / 2, y: b + 1, size: 7.5, font: fuentes.negrita, color: COLORES.azul });
    }
    lineas.forEach((linea, j) => {
      if (p) p.drawText(linea, { x: X_CONTENIDO + 24, y: b, size: 10.5, font: fuentes.texto, color: COLORES.texto });
      b -= j === lineas.length - 1 ? 19 : 13;
    });
  });
  return yTop - b + 6;
}
