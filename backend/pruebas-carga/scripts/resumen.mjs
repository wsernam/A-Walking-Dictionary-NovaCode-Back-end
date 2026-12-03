// Arma en Markdown la tabla del informe (escenario, VUs, peticiones, p95, % de errores) a partir de los
// resúmenes que k6 exporta con --summary-export (resultados/<escenario>.json).
//
//   node scripts/resumen.mjs resultados > INFORME_CI.md
//
// Solo lee archivos; no llama a ningún servicio. Los escenarios que no tengan JSON se omiten, así que
// sirve igual para una corrida de un solo escenario o para la suite completa.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const carpeta = process.argv[2] || 'resultados';

const ESCENARIOS = [
  { id: 'smoke', nombre: 'Smoke', vus: '1' },
  { id: 'carga-40', nombre: 'Carga normal', vus: '40 estudiantes + 1 docente' },
  { id: 'carga-40-limites-reales', nombre: 'Carga normal con límites de producción (referencia)', vus: '40 estudiantes + 1 docente' },
  { id: 'pico-quiz', nombre: 'Pico de apertura de quiz', vus: '40 simultáneos' },
  { id: 'estres', nombre: 'Estrés', vus: 'hasta 300' },
  { id: 'dos-local', nombre: 'DoS local', vus: 'tasa de 300 req/s (hasta 800 VUs)' },
];

function leer(id) {
  const ruta = join(carpeta, `${id}.json`);
  if (!existsSync(ruta)) return null;
  try {
    return JSON.parse(readFileSync(ruta, 'utf8')).metrics ?? null;
  } catch {
    return null;
  }
}

function numero(valor, decimales = 2) {
  if (typeof valor !== 'number' || Number.isNaN(valor)) return '—';
  return valor.toLocaleString('es-CO', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

const ms = (valor) => `${numero(valor)} ms`;
const entero = (valor) => (typeof valor === 'number' ? valor.toLocaleString('es-CO') : '—');

function porcentajeErrores(metrica) {
  if (!metrica) return '—';
  const fraccion = metrica.value ?? metrica.rate;
  return typeof fraccion === 'number' ? `${numero(fraccion * 100)} %` : '—';
}

/** Datos propios de cada escenario (contadores y p95 por endpoint) para la columna de datos extra. */
function datosExtra(id, m) {
  const partes = [];
  const cuenta = (nombre) => m[nombre]?.count;
  if (id === 'pico-quiz') {
    partes.push(`p95 preguntas ${ms(m.quiz_preguntas_ms?.['p(95)'])}`);
    partes.push(`p95 envío ${ms(m.quiz_submit_ms?.['p(95)'])}`);
    partes.push(`envíos 201: ${entero(cuenta('quiz_envios_201'))}`);
    partes.push(`reintentos 409: ${entero(cuenta('quiz_envios_409'))}`);
  }
  if (id === 'estres' || id === 'dos-local') {
    partes.push(`respuestas 5xx: ${entero(cuenta('respuestas_5xx') ?? 0)}`);
  }
  if (id === 'estres') {
    partes.push(`respuestas 429: ${entero(cuenta('respuestas_429') ?? 0)}`);
  }
  if (id === 'dos-local') {
    partes.push(`bloqueos 429 en /auth: ${entero(cuenta('bloqueos_429') ?? 0)}`);
    partes.push(`p95 sonda /health ${ms(m['http_req_duration{endpoint:health_sonda}']?.['p(95)'])}`);
  }
  return partes.join(' · ') || '—';
}

const filas = [];
const estres = [];
for (const escenario of ESCENARIOS) {
  const m = leer(escenario.id);
  if (!m) continue;
  filas.push(
    `| ${escenario.nombre} | ${escenario.vus} | ${entero(m.http_reqs?.count)} | ${ms(m.http_req_duration?.['p(95)'])} | ` +
      `${porcentajeErrores(m.http_req_failed)} | ${datosExtra(escenario.id, m)} |`
  );
  if (escenario.id === 'estres') {
    const escalones = Object.keys(m)
      .map((clave) => clave.match(/^http_req_duration\{escalon:(\d+)\}$/))
      .filter(Boolean)
      .map((coincidencia) => Number(coincidencia[1]))
      .sort((a, b) => a - b);
    for (const vus of escalones) {
      const duracion = m[`http_req_duration{escalon:${vus}}`];
      estres.push(
        `| ${entero(vus)} | ${ms(duracion?.['p(95)'])} | ${ms(duracion?.avg)} | ${porcentajeErrores(m[`http_req_failed{escalon:${vus}}`])} |`
      );
    }
  }
}

const salida = ['## Pruebas de carga, estrés y DoS (k6)', ''];
if (filas.length === 0) {
  salida.push(`No hay resúmenes de k6 en \`${carpeta}/\`.`);
} else {
  salida.push(
    '| Escenario | VUs | Peticiones | p95 | % errores | Datos |',
    '|---|---|---|---|---|---|',
    ...filas,
    ''
  );
  if (estres.length > 0) {
    salida.push(
      '### Estrés por escalón (VUs objetivo)',
      '',
      '| Escalón (VUs) | p95 | media | % errores |',
      '|---|---|---|---|',
      ...estres,
      ''
    );
  }
  salida.push(
    '> Los **hallazgos** los escribe una persona al revisar estos números. Un % de errores alto en',
    '> "Carga normal con límites de producción" es esperable: los 429 vienen del límite global por IP.',
    '> Medido en un solo equipo (k6, backend y PostgreSQL juntos): mide el código del backend, no la',
    '> capacidad de Render ni de Supabase; sirve como comparación relativa, no como garantía.'
  );
}

console.log(salida.join('\n'));
