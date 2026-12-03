// Escenario 4 — ESTRÉS: se sube la carga por escalones (20 → 300 VUs, sin tiempo de espera casi) hasta
// encontrar el punto donde los tiempos se degradan o aparecen errores. Solo local.
//   k6 run -e JWT_SECRET=<secreto> --summary-export=resultados/estres.json k6/estres.js
//
// Los umbrales NO abortan la prueba: el objetivo es ver dónde se rompe. Lo que importa es leer,
// por escalón, p95 y errores: el resumen los trae con la etiqueta {escalon:<VUs objetivo>}.
// Hipótesis a confirmar con los datos (no son resultados): el pool de pg tiene 10 conexiones por
// defecto (config/db.js no define `max`), y los límites de 300/15 min por IP devolverían 429.

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import {
  API,
  MAZO_CON_TARJETAS_APROBADAS,
  asegurarLocal,
  conToken as conTokenBase,
  crearQuiz,
  estudianteDeVu,
  tokenEstudiante,
} from './lib/common.js';

asegurarLocal();

const PASO = __ENV.PASO || '1m';
const ESCALONES = (__ENV.ESCALONES || '20,40,80,120,160,200,300').split(',').map(Number);

// Duración de un escalón en ms (acepta 30s, 40s, 1m...). Sirve para etiquetar cada petición con el
// escalón en que se hizo: así el resumen trae p95 y % de errores POR ESCALÓN y se ve dónde se degrada.
const PASO_MS = /m$/.test(PASO) ? parseFloat(PASO) * 60000 : parseFloat(PASO) * 1000;

const respuestas5xx = new Counter('respuestas_5xx');
const respuestas429 = new Counter('respuestas_429');

export const options = {
  scenarios: {
    estres: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [...ESCALONES.map((target) => ({ duration: PASO, target })), { duration: '30s', target: 0 }],
      gracefulRampDown: '20s',
    },
  },
  thresholds: {
    // Informativos: marcan en rojo al romperse, pero no detienen la prueba.
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<2000'],
    respuestas_5xx: ['count==0'],
    // Un umbral por escalón (que siempre pasa) solo para que k6 reporte su p95 y errores en el resumen.
    ...Object.fromEntries(
      ESCALONES.flatMap((v) => [
        [`http_req_duration{escalon:${v}}`, ['max>=0']],
        [`http_req_failed{escalon:${v}}`, ['rate>=0']],
      ])
    ),
  },
};

export function setup() {
  const quiz = crearQuiz({ aperturaEnSeg: 0, ventanaMin: 240, limiteMin: 60, titulo: 'Estrés' });
  return { quizId: quiz.id, inicio: Date.now() };
}

/** Escalón (VUs objetivo) en que cae este instante, según el tiempo desde el inicio de la prueba. */
function escalonActual(inicio) {
  const i = Math.min(Math.floor((Date.now() - inicio) / PASO_MS), ESCALONES.length - 1);
  return String(ESCALONES[Math.max(i, 0)]);
}

function contar(r) {
  if (r.status >= 500) respuestas5xx.add(1);
  if (r.status === 429) respuestas429.add(1);
  return r;
}

export default function (datos) {
  const token = tokenEstudiante(estudianteDeVu());
  const dado = Math.random();
  const escalon = escalonActual(datos.inicio);
  const conToken = (t, endpoint) => conTokenBase(t, endpoint, { tags: { endpoint, escalon } });

  if (dado < 0.3) {
    const r = contar(http.get(`${API}/quizzes/mine`, conToken(token, 'quizzes_mine')));
    check(r, { 'quizzes/mine 200': (x) => x.status === 200 });
  } else if (dado < 0.55) {
    const r = contar(http.get(`${API}/quizzes/${datos.quizId}/preguntas`, conToken(token, 'quiz_preguntas')));
    check(r, { 'preguntas 200': (x) => x.status === 200 });
  } else if (dado < 0.75) {
    const r = contar(http.get(`${API}/decks`, conToken(token, 'decks_listar')));
    check(r, { 'decks 200': (x) => x.status === 200 });
  } else if (dado < 0.9) {
    const r = contar(http.get(`${API}/dictionary`, conToken(token, 'diccionario')));
    check(r, { 'diccionario 200': (x) => x.status === 200 });
  } else {
    const r = contar(http.get(`${API}/decks/${MAZO_CON_TARJETAS_APROBADAS}`, conToken(token, 'decks_detalle')));
    check(r, { 'decks/:id 200': (x) => x.status === 200 });
  }
  sleep(Math.random() * 0.3);
}
