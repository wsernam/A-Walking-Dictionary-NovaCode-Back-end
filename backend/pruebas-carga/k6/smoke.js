// Escenario 1 — SMOKE: 1 VU, ~30 s. ¿Los endpoints principales responden bien con carga mínima?
// Es el único escenario que se puede apuntar a un entorno de pruebas separado (con aviso previo):
//   k6 run -e BASE_URL=https://staging... -e JWT_SECRET=<el de ese entorno> k6/smoke.js
// Local:
//   k6 run -e JWT_SECRET=<secreto> --summary-export=resultados/smoke.json k6/smoke.js

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { API, BASE_URL, MAZO_CON_TARJETAS_APROBADAS, conToken, sinToken, tokenDocente, tokenEstudiante } from './lib/common.js';

export const options = {
  vus: 1,
  duration: __ENV.DURACION || '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<800'],
    checks: ['rate>0.99'],
  },
};

const ok = (r, nombre) => check(r, { [`${nombre} responde 200`]: (x) => x.status === 200 });

export default function () {
  const estudiante = tokenEstudiante(1);
  const docente = tokenDocente();

  group('publico / invitado', () => {
    ok(http.get(`${BASE_URL}/health`, sinToken('health')), 'GET /health');
    ok(http.get(`${API}/decks`, sinToken('decks_listar')), 'GET /decks');
    ok(http.get(`${API}/decks/${MAZO_CON_TARJETAS_APROBADAS}`, sinToken('decks_detalle')), 'GET /decks/:id');
    ok(http.get(`${API}/dictionary`, sinToken('diccionario')), 'GET /dictionary');
    ok(http.get(`${API}/courses`, sinToken('cursos')), 'GET /courses');
  });

  group('estudiante', () => {
    ok(http.get(`${API}/quizzes/mine`, conToken(estudiante, 'quizzes_mine')), 'GET /quizzes/mine');
    ok(http.get(`${API}/decks`, conToken(estudiante, 'decks_listar_auth')), 'GET /decks (con sesión)');
  });

  group('docente', () => {
    ok(http.get(`${API}/quizzes`, conToken(docente, 'quizzes_listar')), 'GET /quizzes');
    ok(
      http.get(`${API}/teacher/analytics/deck/${MAZO_CON_TARJETAS_APROBADAS}`, conToken(docente, 'analitica_mazo')),
      'GET /teacher/analytics/deck/:id'
    );
  });

  sleep(1);
}
