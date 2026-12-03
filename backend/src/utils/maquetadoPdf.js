/**
 * @file maquetadoPdf.js
 * @brief Herramientas de maquetado compartidas por todos los PDF (HU-3.3 y reportes HU-018 a
 * HU-021): tamaño de página, márgenes, paleta, fuentes, ajuste de línea, etiquetas, numeración,
 * maquetador con salto de página, encabezado de portada y pies. Extraído de
 * ExportarPDFService.js sin cambiar el comportamiento; ExportarPDFService.js las sigue
 * re-exportando para no cambiar los imports existentes.
 */

import { StandardFonts, rgb } from 'pdf-lib';

/** @brief Tamaño de página A4 en puntos PDF (72 puntos = 1 pulgada). */
export const PAGE_SIZE = [595.28, 841.89];
export const [ANCHO_PAGINA, ALTO_PAGINA] = PAGE_SIZE;
/** @brief Margen lateral en puntos (~2cm), para cumplir "márgenes académicos" (CA-3.3.3). */
export const MARGEN = 56;
/** @brief Límite inferior del contenido; deja sitio al pie de página. */
export const LIMITE_INFERIOR = 70;
export const ANCHO_UTIL = ANCHO_PAGINA - MARGEN * 2;
/**
 * @brief Convierte un color hexadecimal (#RRGGBB) al formato de pdf-lib.
 * @param {string} color - Color en formato "#RRGGBB".
 * @return {import('pdf-lib').RGB} Color para pdf-lib.
 */
function hex(color) {
  const n = parseInt(color.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** @brief Paleta de la app (sidebar del docente y del estudiante). */
export const COLORES = {
  azul: hex('#14237A'),
  rojo: hex('#A51C30'),
  texto: hex('#1F2430'),
  gris: hex('#5F6573'),
  linea: hex('#DDE0E8'),
  fondo: hex('#F3F4F9'),
  azulSuave: hex('#E4E8F7'),
  rojoSuave: hex('#F8E5E8'),
  blanco: rgb(1, 1, 1),
};

/**
 * @brief Incrusta en el documento las fuentes estándar que usa el diseño.
 * @param {import('pdf-lib').PDFDocument} doc - Documento PDF.
 * @return {Promise<{texto, negrita, cursiva, titulo}>} Fuentes listas para dibujar.
 */
export async function cargarFuentes(doc) {
  return {
    texto: await doc.embedFont(StandardFonts.Helvetica),
    negrita: await doc.embedFont(StandardFonts.HelveticaBold),
    cursiva: await doc.embedFont(StandardFonts.HelveticaOblique),
    titulo: await doc.embedFont(StandardFonts.TimesRomanBold),
  };
}

/**
 * @brief Parte un texto en líneas que caben dentro de un ancho máximo, midiendo cada palabra
 * con la fuente/tamaño dados (pdf-lib no hace ajuste de línea automático).
 * @param {string} texto - Texto a partir en líneas (null/undefined se trata como cadena vacía).
 * @param {import('pdf-lib').PDFFont} fuente - Fuente embebida con la que se medirá el texto.
 * @param {number} tamano - Tamaño de fuente en puntos.
 * @param {number} anchoMax - Ancho máximo disponible, en puntos.
 * @return {string[]} Líneas resultantes; siempre al menos una (posiblemente vacía).
 */
export function partirEnLineas(texto, fuente, tamano, anchoMax) {
  const palabras = String(texto ?? '').split(/\s+/).filter(Boolean);
  const lineas = [];
  let actual = '';
  for (const palabra of palabras) {
    const candidata = actual ? `${actual} ${palabra}` : palabra;
    if (fuente.widthOfTextAtSize(candidata, tamano) > anchoMax && actual) {
      lineas.push(actual);
      actual = palabra;
    } else {
      actual = candidata;
    }
  }
  if (actual) lineas.push(actual);
  return lineas.length > 0 ? lineas : [''];
}

/**
 * @brief Dibuja una etiqueta redondeada (como las de variante regional en la app).
 * @param {import('pdf-lib').PDFPage} pagina - Página donde dibujar.
 * @param {string} texto - Texto de la etiqueta.
 * @param {Object} opciones - { x, y (borde inferior), fuente, tamano, fondo, color }.
 * @return {number} Ancho ocupado, para colocar la siguiente etiqueta a la derecha.
 */
export function dibujarEtiqueta(pagina, texto, { x, y, fuente, tamano = 8, fondo, color }) {
  const alto = tamano + 8;
  const ancho = fuente.widthOfTextAtSize(texto, tamano) + 16;
  const r = alto / 2;
  pagina.drawSvgPath(
    `M ${r} 0 H ${ancho - r} A ${r} ${r} 0 0 1 ${ancho - r} ${alto} H ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`,
    { x, y: y + alto, color: fondo }
  );
  pagina.drawText(texto, { x: x + 8, y: y + (alto - tamano * 0.7) / 2, size: tamano, font: fuente, color });
  return ancho;
}

/**
 * @brief Dibuja un número dentro de un círculo de color (numeración de tarjetas y preguntas).
 * @param {import('pdf-lib').PDFPage} pagina - Página donde dibujar.
 * @param {number} numero - Número a mostrar.
 * @param {Object} opciones - { x, y (centro), fuente, radio }.
 */
export function dibujarNumero(pagina, numero, { x, y, fuente, radio = 9 }) {
  const texto = String(numero);
  const tamano = texto.length > 2 ? 7 : 8.5;
  pagina.drawCircle({ x, y, size: radio, color: COLORES.azul });
  pagina.drawText(texto, {
    x: x - fuente.widthOfTextAtSize(texto, tamano) / 2,
    y: y - tamano * 0.35,
    size: tamano,
    font: fuente,
    color: COLORES.blanco,
  });
}

/**
 * @brief Helper de maquetado: mantiene la página y la posición Y actuales y crea páginas nuevas
 * al llegar al límite inferior (CA-3.3.3, estructura limpia sin contenido cortado entre
 * páginas). Las páginas de continuación llevan un encabezado corrido con el título.
 * @param {import('pdf-lib').PDFDocument} doc - Documento PDF.
 * @param {Object} fuentes - Fuentes de cargarFuentes().
 * @param {string} tituloCorrido - Texto del encabezado de las páginas de continuación.
 * @return {Object} { pagina, y, bajar(d), asegurarEspacio(alto), nuevaPagina(), paginaLimpia() }.
 */
export function crearMaquetador(doc, fuentes, tituloCorrido) {
  let pagina = doc.addPage(PAGE_SIZE);
  let y = ALTO_PAGINA - MARGEN;

  // Página nueva sin encabezado corrido (la usa la hoja de respuestas del quiz).
  function paginaLimpia() {
    pagina = doc.addPage(PAGE_SIZE);
    y = ALTO_PAGINA - MARGEN;
  }

  // Página de continuación: franja azul, título corrido y línea divisoria.
  function nuevaPagina() {
    paginaLimpia();
    pagina.drawRectangle({ x: 0, y: ALTO_PAGINA - 4, width: ANCHO_PAGINA, height: 4, color: COLORES.azul });
    pagina.drawText(tituloCorrido, { x: MARGEN, y: ALTO_PAGINA - 32, size: 8, font: fuentes.texto, color: COLORES.gris });
    pagina.drawLine({
      start: { x: MARGEN, y: ALTO_PAGINA - 40 },
      end: { x: ANCHO_PAGINA - MARGEN, y: ALTO_PAGINA - 40 },
      thickness: 0.5,
      color: COLORES.linea,
    });
    y = ALTO_PAGINA - 64;
  }

  return {
    get pagina() { return pagina; },
    get y() { return y; },
    bajar(d) { y -= d; },
    asegurarEspacio(alto) { if (y - alto < LIMITE_INFERIOR) nuevaPagina(); },
    nuevaPagina,
    paginaLimpia,
  };
}

/**
 * @brief Dibuja el encabezado de portada: franja azul superior, fondo suave, etiqueta en rojo,
 * título con serif (como en la app), subtítulo y etiquetas.
 * @param {Object} m - Maquetador (debe estar al inicio de una página).
 * @param {Object} fuentes - Fuentes de cargarFuentes().
 * @param {Object} datos - { etiqueta, titulo, subtitulo, insignias: [{texto, fondo, color}] }.
 */
export function dibujarEncabezado(m, fuentes, { etiqueta, titulo, subtitulo, insignias = [] }) {
  const p = m.pagina;
  const lineasTitulo = partirEnLineas(titulo, fuentes.titulo, 22, ANCHO_UTIL);
  const alto = 46 + lineasTitulo.length * 25 + (subtitulo ? 16 : 0) + (insignias.length ? 26 : 0) + 4;
  const base = ALTO_PAGINA - alto;

  p.drawRectangle({ x: 0, y: base, width: ANCHO_PAGINA, height: alto, color: COLORES.fondo });
  p.drawRectangle({ x: 0, y: ALTO_PAGINA - 5, width: ANCHO_PAGINA, height: 5, color: COLORES.azul });
  p.drawLine({ start: { x: 0, y: base }, end: { x: ANCHO_PAGINA, y: base }, thickness: 1, color: COLORES.rojo });

  let y = ALTO_PAGINA - 30;
  p.drawText(etiqueta, { x: MARGEN, y, size: 7.5, font: fuentes.negrita, color: COLORES.rojo });
  y -= 26;
  for (const linea of lineasTitulo) {
    p.drawText(linea, { x: MARGEN, y, size: 22, font: fuentes.titulo, color: COLORES.azul });
    y -= 25;
  }
  if (subtitulo) {
    y += 6;
    p.drawText(subtitulo, { x: MARGEN, y, size: 10.5, font: fuentes.texto, color: COLORES.gris });
    y -= 10;
  }
  let x = MARGEN;
  for (const { texto, fondo, color } of insignias) {
    x += dibujarEtiqueta(p, texto, { x, y: y - 16, fuente: fuentes.negrita, tamano: 8, fondo, color }) + 6;
  }

  m.bajar(alto - (ALTO_PAGINA - m.y) + 24);
}

/**
 * @brief Dibuja el pie de todas las páginas (nombre de la plataforma y "Página X de Y"). Se
 * llama al final, cuando ya se conoce el total de páginas.
 * @param {import('pdf-lib').PDFDocument} doc - Documento PDF.
 * @param {Object} fuentes - Fuentes de cargarFuentes().
 */
export function dibujarPies(doc, fuentes) {
  const paginas = doc.getPages();
  paginas.forEach((p, i) => {
    p.drawLine({ start: { x: MARGEN, y: 44 }, end: { x: ANCHO_PAGINA - MARGEN, y: 44 }, thickness: 0.5, color: COLORES.linea });
    p.drawText('A Walking Dictionary · Literatura Anglófona · Universidad del Cauca', {
      x: MARGEN, y: 30, size: 7.5, font: fuentes.texto, color: COLORES.gris,
    });
    const numero = `Página ${i + 1} de ${paginas.length}`;
    p.drawText(numero, {
      x: ANCHO_PAGINA - MARGEN - fuentes.texto.widthOfTextAtSize(numero, 7.5),
      y: 30, size: 7.5, font: fuentes.texto, color: COLORES.gris,
    });
  });
}
