// Escenario 3 — PICO DE APERTURA DE QUIZ: los 40 estudiantes entran al mismo tiempo cuando abre el
// quiz, piden las preguntas y envían. Es el momento más pesado del semestre. Solo local.
//   k6 run -e JWT_SECRET=<secreto> --summary-export=resultados/pico-quiz.json k6/pico-quiz.js
//
// setup() crea un quiz nuevo que abre en APERTURA_SEG segundos (un estudiante solo puede enviar una
// vez por quiz, así que cada ejecución necesita uno nuevo). Los 40 VUs arrancan justo al abrir.
//
// Flujo de cada estudiante: GET /quizzes/mine → GET /quizzes/:id/preguntas → "pensar" →
// POST /quizzes/:id/submit → GET /quizzes/:id/result.
// Casos de borde (CA-3.2.3): los VUs 1-5 repiten el envío (espera 409) y los VUs 6-10 mandan dos
// envíos SIMULTÁNEOS (espera exactamente un 201 y un 409, por el índice único quiz_id+estudiante_id).

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { API, asegurarLocal, conToken, crearQuiz, pensar, tokenEstudiante } from './lib/common.js';

asegurarLocal();

const APERTURA_SEG = Number(__ENV.APERTURA_SEG || 15);
const VUS = Number(__ENV.VUS || 40);

const preguntasMs = new Trend('quiz_preguntas_ms', true);
const submitMs = new Trend('quiz_submit_ms', true);
const enviosCreados = new Counter('quiz_envios_201');
const enviosRepetidos = new Counter('quiz_envios_409');

export const options = {
  scenarios: {
    pico: {
      executor: 'per-vu-iterations',
      vus: VUS,
      iterations: 1,
      startTime: `${APERTURA_SEG + 1}s`,
      maxDuration: '5m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    quiz_preguntas_ms: ['p(95)<1000'],
    quiz_submit_ms: ['p(95)<1500'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  const quiz = crearQuiz({ aperturaEnSeg: APERTURA_SEG, ventanaMin: 120, limiteMin: 30, titulo: 'Pico de apertura' });
  console.log(`Quiz ${quiz.id} abre ${quiz.apertura}`);
  return { quizId: quiz.id };
}

// Un 409 es la respuesta CORRECTA a un reintento; no debe contar como error HTTP.
const esperar409 = http.expectedStatuses({ min: 200, max: 399 }, 409);

export default function (datos) {
  const n = __VU;
  const token = tokenEstudiante(n);
  const { quizId } = datos;

  sleep(Math.random() * 2); // los estudiantes no hacen clic en el mismo milisegundo

  const mios = http.get(`${API}/quizzes/mine`, conToken(token, 'quizzes_mine'));
  check(mios, { 'GET /quizzes/mine 200': (r) => r.status === 200 });

  const pr = http.get(`${API}/quizzes/${quizId}/preguntas`, conToken(token, 'quiz_preguntas'));
  preguntasMs.add(pr.timings.duration);
  const preguntasOk = check(pr, {
    'GET /preguntas 200': (r) => r.status === 200,
    'las preguntas no traen la respuesta correcta': (r) => r.status === 200 && r.json('preguntas.0.respuesta_correcta') === undefined,
  });
  if (!preguntasOk) return;

  const preguntas = pr.json('preguntas');
  const respuestas = preguntas.map((p) => ({ pregunta_id: p.id_pregunta, respuesta_estudiante: p.opcion_a }));
  const cuerpo = JSON.stringify({ respuestas, tiempo_empleado_seg: 60 });

  sleep(pensar(Number(__ENV.PENSAR_MIN || 5), Number(__ENV.PENSAR_MAX || 15)));

  if (n >= 6 && n <= 10) {
    // Doble clic: dos envíos a la vez. Debe quedar exactamente un resultado.
    const params = { ...conToken(token, 'quiz_submit_doble'), responseCallback: esperar409 };
    const [a, b] = http.batch([
      ['POST', `${API}/quizzes/${quizId}/submit`, cuerpo, params],
      ['POST', `${API}/quizzes/${quizId}/submit`, cuerpo, params],
    ]);
    const estados = [a.status, b.status].sort();
    check(null, { 'doble envío: un 201 y un 409': () => estados[0] === 201 && estados[1] === 409 });
    enviosCreados.add(1);
    enviosRepetidos.add(1);
  } else {
    const s = http.post(`${API}/quizzes/${quizId}/submit`, cuerpo, conToken(token, 'quiz_submit'));
    submitMs.add(s.timings.duration);
    const creado = check(s, {
      'POST /submit 201': (r) => r.status === 201,
      'calificación entre 0 y 5': (r) => r.status === 201 && Number(r.json('resultado.calificacion')) >= 0 && Number(r.json('resultado.calificacion')) <= 5,
    });
    if (creado) enviosCreados.add(1);

    if (n <= 5) {
      const repetido = http.post(`${API}/quizzes/${quizId}/submit`, cuerpo, {
        ...conToken(token, 'quiz_submit_repetido'),
        responseCallback: esperar409,
      });
      check(repetido, { 'reintento rechazado con 409': (r) => r.status === 409 });
      enviosRepetidos.add(1);
    }
  }

  const res = http.get(`${API}/quizzes/${quizId}/result`, conToken(token, 'quiz_resultado'));
  check(res, { 'GET /result 200': (r) => r.status === 200 });
}
