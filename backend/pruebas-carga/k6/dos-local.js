// Escenario 5 — DoS (denegación de servicio), SOLO EN LOCAL. El script se niega a correr contra
// cualquier host que no sea localhost. Nunca contra Render ni Supabase.
//   k6 run -e JWT_SECRET=<secreto> --summary-export=resultados/dos-local.json k6/dos-local.js
//
// Cuatro ataques en secuencia, mientras un VU "sonda" mide si /health sigue respondiendo:
//   A. inundación de peticiones públicas (GET /decks sin sesión) a tasa fija (RPS, por defecto 300).
//   B. fuerza bruta contra POST /auth/google: debe aparecer 429 pasado RATE_LIMIT_AUTH_MAX (20).
//   C. exportación de PDF concurrente (pdf-lib consume CPU): docente pidiendo mazo y quiz en paralelo.
//   D. cuerpo gigante (1 MB) contra una ruta autenticada: express.json() debe cortar con 413.
// Fuera de alcance de k6 (usar JMeter u otra herramienta, ver README): Slowloris/conexiones lentas.
//
// OJO: B deja el contador de intentos fallidos de /auth en memoria; reinicie el backend después.

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import {
  API,
  BASE_URL,
  MAZO_CON_TARJETAS_APROBADAS,
  asegurarLocal,
  conToken,
  crearQuiz,
  sinToken,
  tokenDocente,
} from './lib/common.js';

asegurarLocal();

const RPS = Number(__ENV.RPS || 300);
const respuestas5xx = new Counter('respuestas_5xx');
const bloqueos429 = new Counter('bloqueos_429');

export const options = {
  scenarios: {
    sonda_salud: {
      executor: 'constant-vus',
      exec: 'sonda',
      vus: 1,
      duration: '3m10s',
    },
    a_inundacion: {
      executor: 'constant-arrival-rate',
      exec: 'inundacion',
      rate: RPS,
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 100,
      maxVUs: 800,
      startTime: '5s',
    },
    b_fuerza_bruta_auth: {
      executor: 'per-vu-iterations',
      exec: 'fuerzaBruta',
      vus: 1,
      iterations: 60,
      startTime: '1m20s',
      maxDuration: '1m',
    },
    c_pdf_concurrente: {
      executor: 'constant-vus',
      exec: 'pdfConcurrente',
      vus: Number(__ENV.VUS_PDF || 20),
      duration: '45s',
      startTime: '1m40s',
    },
    d_cuerpo_gigante: {
      executor: 'per-vu-iterations',
      exec: 'cuerpoGigante',
      vus: 1,
      iterations: 5,
      startTime: '2m40s',
      maxDuration: '30s',
    },
  },
  thresholds: {
    // ¿El servicio sigue vivo mientras lo atacan? (mismo criterio que estrés: informativo)
    'http_req_duration{endpoint:health_sonda}': ['p(95)<1000'],
    'http_req_failed{endpoint:health_sonda}': ['rate<0.01'],
    respuestas_5xx: ['count==0'],
    // B: la defensa tiene que activarse (al menos un 429).
    bloqueos_429: ['count>0'],
    'checks{scenario:b_fuerza_bruta_auth}': ['rate==1'],
    'checks{scenario:d_cuerpo_gigante}': ['rate==1'],
  },
};

export function setup() {
  const quiz = crearQuiz({ aperturaEnSeg: 0, ventanaMin: 240, limiteMin: 60, titulo: 'DoS local' });
  return { quizId: quiz.id };
}

// Respuestas esperadas en cada ataque: no deben contar como "error HTTP" del resumen.
const esperadosAuth = http.expectedStatuses(400, 401, 429);
const esperado413 = http.expectedStatuses(413);

export function sonda() {
  const r = http.get(`${BASE_URL}/health`, { ...sinToken('health_sonda'), timeout: '5s' });
  check(r, { 'sonda /health 200': (x) => x.status === 200 });
  if (r.status >= 500) respuestas5xx.add(1);
  sleep(1);
}

export function inundacion() {
  const r = http.get(`${API}/decks`, sinToken('inundacion_decks'));
  if (r.status >= 500) respuestas5xx.add(1);
}

export function fuerzaBruta() {
  const r = http.post(`${API}/auth/google`, JSON.stringify({ idToken: 'token-invalido' }), {
    headers: { 'Content-Type': 'application/json' },
    tags: { endpoint: 'auth_fuerza_bruta' },
    responseCallback: esperadosAuth,
  });
  if (r.status === 429) bloqueos429.add(1);
  check(r, { 'rechazado (400/401) o bloqueado (429)': (x) => [400, 401, 429].includes(x.status) });
}

export function pdfConcurrente(datos) {
  const token = tokenDocente();
  const a = http.get(`${API}/decks/${MAZO_CON_TARJETAS_APROBADAS}/export-pdf`, conToken(token, 'pdf_mazo'));
  const b = http.get(`${API}/quizzes/${datos.quizId}/export-pdf`, conToken(token, 'pdf_quiz'));
  if (a.status >= 500 || b.status >= 500) respuestas5xx.add(1);
  check(a, { 'PDF de mazo 200': (x) => x.status === 200 });
  check(b, { 'PDF de quiz 200': (x) => x.status === 200 });
}

export function cuerpoGigante() {
  const relleno = 'x'.repeat(1024 * 1024);
  const r = http.post(`${API}/decks`, JSON.stringify({ nombre_lectura: relleno }), {
    ...conToken(tokenDocente(), 'cuerpo_gigante'),
    responseCallback: esperado413,
  });
  check(r, { 'cuerpo de 1 MB rechazado con 413': (x) => x.status === 413 });
}
