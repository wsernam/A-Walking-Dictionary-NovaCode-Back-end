// Escenario 2 — CARGA NORMAL: 40 estudiantes (el tamaño del curso) navegando durante ~6 minutos,
// más 1 docente consultando analíticas. Solo local.
//   k6 run -e JWT_SECRET=<secreto> --summary-export=resultados/carga-40.json k6/carga-40.js
//
// Mezcla de acciones de un estudiante (pesos): ver sus quices 35 %, listar mazos 25 %, diccionario
// 20 %, detalle de mazo 10 %, abrir sesión de repaso SM-2 10 %. Se evitan a propósito las rutas con
// límite por IP de 300/15 min (/users/:id, POST /decks/:id/cards, /students/:id/context): con 40
// VUs desde una sola IP devolverían 429 y taparían los tiempos reales (ver README).

import http from 'k6/http';
import { check, sleep } from 'k6';
import {
  API,
  ID_BASE,
  MAZO_CON_TARJETAS_APROBADAS,
  asegurarLocal,
  conToken,
  estudianteDeVu,
  pensar,
  tokenDocente,
  tokenEstudiante,
} from './lib/common.js';

asegurarLocal();

const VUS = Number(__ENV.VUS || 40);

export const options = {
  scenarios: {
    estudiantes: {
      executor: 'ramping-vus',
      exec: 'estudiante',
      startVUs: 0,
      stages: [
        { duration: __ENV.SUBIDA || '1m', target: VUS },
        { duration: __ENV.SOSTENIDO || '4m', target: VUS },
        { duration: __ENV.BAJADA || '30s', target: 0 },
      ],
      gracefulRampDown: '15s',
    },
    docente: {
      executor: 'constant-vus',
      exec: 'docente',
      vus: 1,
      duration: __ENV.DURACION_DOCENTE || '5m30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<800'],
    'http_req_duration{endpoint:quizzes_mine}': ['p(95)<500'],
    'http_req_duration{endpoint:decks_listar}': ['p(95)<500'],
    'http_req_duration{endpoint:diccionario}': ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

const sesionOk = (r) => r.status === 200;

export function estudiante() {
  const n = estudianteDeVu();
  const token = tokenEstudiante(n);
  const dado = Math.random();

  if (dado < 0.35) {
    const r = http.get(`${API}/quizzes/mine`, conToken(token, 'quizzes_mine'));
    check(r, { 'GET /quizzes/mine 200': sesionOk });
  } else if (dado < 0.6) {
    const r = http.get(`${API}/decks`, conToken(token, 'decks_listar'));
    check(r, { 'GET /decks 200': sesionOk });
  } else if (dado < 0.8) {
    const r = http.get(`${API}/dictionary`, conToken(token, 'diccionario'));
    check(r, { 'GET /dictionary 200': sesionOk });
  } else if (dado < 0.9) {
    const r = http.get(`${API}/decks/${MAZO_CON_TARJETAS_APROBADAS}`, conToken(token, 'decks_detalle'));
    check(r, { 'GET /decks/:id 200': sesionOk });
  } else {
    const r = http.post(
      `${API}/study/review-session`,
      JSON.stringify({ inscripcion_id: ID_BASE + n - 1 }),
      conToken(token, 'estudio_sesion')
    );
    check(r, { 'POST /study/review-session 200': sesionOk });
  }
  sleep(pensar(1, 4));
}

export function docente() {
  const token = tokenDocente();
  const a = http.get(`${API}/teacher/analytics/deck/${MAZO_CON_TARJETAS_APROBADAS}`, conToken(token, 'analitica_mazo'));
  check(a, { 'GET analytics 200': sesionOk });
  const q = http.get(`${API}/quizzes`, conToken(token, 'quizzes_listar'));
  check(q, { 'GET /quizzes 200': sesionOk });
  sleep(pensar(3, 8));
}
