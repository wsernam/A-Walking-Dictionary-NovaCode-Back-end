// Pruebas unitarias de src/services/EstudioService.js — sesión de repaso con repetición espaciada,
// HU-010 (HU-4.1 en CLAUDE.md): CA-10.1, CA-10.2, CA-10.3. Los repositorios y SM2Service se
// simulan: no hay base de datos y el cálculo SM-2 ya tiene sus propias pruebas (SM2Service.test.js).
// Qué tarjetas están disponibles (aprobadas, de mazos ya abiertos, inscripción activa) lo decide el
// SQL de EstudioRepository, que no se prueba aquí.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EstudioService } from '../../src/services/EstudioService.js';
import { InscripcionRepository } from '../../src/repositories/InscripcionRepository.js';
import { EstudioRepository } from '../../src/repositories/EstudioRepository.js';
import { ProgresoEstudioRepository } from '../../src/repositories/ProgresoEstudioRepository.js';
import { SM2Service } from '../../src/services/SM2Service.js';

vi.mock('../../src/repositories/InscripcionRepository.js', () => ({
  InscripcionRepository: { obtenerPorId: vi.fn() },
}));
vi.mock('../../src/repositories/EstudioRepository.js', () => ({
  EstudioRepository: { listarTarjetasDisponibles: vi.fn() },
}));
vi.mock('../../src/repositories/ProgresoEstudioRepository.js', () => ({
  ProgresoEstudioRepository: { obtenerPorInscripcionYTarjeta: vi.fn(), crearOActualizar: vi.fn() },
}));
vi.mock('../../src/services/SM2Service.js', () => ({
  SM2Service: { calcular: vi.fn() },
}));

const AHORA = new Date('2026-11-20T15:00:00Z');
const AYER = '2026-11-19T15:00:00Z';
const HACE_UNA_SEMANA = '2026-11-13T15:00:00Z';
const MANANA = '2026-11-21T15:00:00Z';
const EN_UNA_SEMANA = '2026-11-27T15:00:00Z';

const tarjeta = (id_tarjeta) => ({ id_tarjeta, palabra: `palabra${id_tarjeta}`, estado: 'revisado_docente' });

/** Simula el progreso SM-2 guardado por id de tarjeta (sin fila = tarjeta nunca estudiada). */
function conProgreso(porTarjeta) {
  ProgresoEstudioRepository.obtenerPorInscripcionYTarjeta.mockImplementation(
    async (_inscripcion, idTarjeta) => porTarjeta[idTarjeta] ?? null
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AHORA);
  InscripcionRepository.obtenerPorId.mockResolvedValue({ id_inscripcion: 5, estado: 'activa' });
  EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([]);
  conProgreso({});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('EstudioService.iniciarSesion — CA-10.1 (tarjetas de la sesión)', () => {
  it('una inscripción inexistente lanza 404 ENROLLMENT_NOT_FOUND sin buscar tarjetas', async () => {
    InscripcionRepository.obtenerPorId.mockResolvedValue(null);

    await expect(EstudioService.iniciarSesion(5)).rejects.toMatchObject({
      status: 404,
      code: 'ENROLLMENT_NOT_FOUND',
    });
    expect(EstudioRepository.listarTarjetasDisponibles).not.toHaveBeenCalled();
  });

  it.each(['retirada', 'inactiva'])('una inscripción en estado %j lanza 400 ENROLLMENT_INACTIVE', async (estado) => {
    InscripcionRepository.obtenerPorId.mockResolvedValue({ id_inscripcion: 5, estado });

    await expect(EstudioService.iniciarSesion(5)).rejects.toMatchObject({
      status: 400,
      code: 'ENROLLMENT_INACTIVE',
    });
    expect(EstudioRepository.listarTarjetasDisponibles).not.toHaveBeenCalled();
  });

  it('sin tarjetas disponibles devuelve una sesión vacía', async () => {
    await expect(EstudioService.iniciarSesion(5)).resolves.toEqual({
      inscripcion_id: 5,
      total_tarjetas: 0,
      tarjetas: [],
    });
    expect(EstudioRepository.listarTarjetasDisponibles).toHaveBeenCalledWith(5);
  });

  it('una tarjeta nunca estudiada sale con progreso null', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1)]);

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.total_tarjetas).toBe(1);
    expect(sesion.tarjetas[0]).toEqual({ ...tarjeta(1), progreso: null });
    expect(ProgresoEstudioRepository.obtenerPorInscripcionYTarjeta).toHaveBeenCalledWith(5, 1);
  });

  it('devuelve todas las tarjetas, también las que aún no tocaba repasar (decisión 2026-09-30)', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1), tarjeta(2)]);
    conProgreso({
      1: { factor_facilidad: '2.50', fecha_proximo_repaso: EN_UNA_SEMANA },
      2: { factor_facilidad: '2.50', fecha_proximo_repaso: MANANA },
    });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.total_tarjetas).toBe(2);
  });
});

describe('EstudioService.iniciarSesion — CA-10.2 (orden según SM-2)', () => {
  it('ordena: vencidas, luego nuevas, luego pendientes', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1), tarjeta(2), tarjeta(3)]);
    conProgreso({
      1: { factor_facilidad: '2.50', fecha_proximo_repaso: MANANA }, // pendiente
      // 2: nueva
      3: { factor_facilidad: '2.50', fecha_proximo_repaso: AYER }, // vencida
    });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.tarjetas.map((t) => t.id_tarjeta)).toEqual([3, 2, 1]);
  });

  it('las vencidas van de la más atrasada a la menos atrasada', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1), tarjeta(2)]);
    conProgreso({
      1: { factor_facilidad: '2.50', fecha_proximo_repaso: AYER },
      2: { factor_facilidad: '2.50', fecha_proximo_repaso: HACE_UNA_SEMANA },
    });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.tarjetas.map((t) => t.id_tarjeta)).toEqual([2, 1]);
  });

  it('una tarjeta que vence justo ahora cuenta como vencida', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1), tarjeta(2)]);
    conProgreso({ 1: { factor_facilidad: '2.50', fecha_proximo_repaso: AHORA.toISOString() } });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.tarjetas.map((t) => t.id_tarjeta)).toEqual([1, 2]);
  });

  it('un progreso sin fecha_proximo_repaso cuenta como vencido y va antes que las demás vencidas', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1), tarjeta(2), tarjeta(3)]);
    conProgreso({
      1: { factor_facilidad: '2.50', fecha_proximo_repaso: HACE_UNA_SEMANA },
      2: { factor_facilidad: '2.50', fecha_proximo_repaso: null },
      // 3: nueva
    });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.tarjetas.map((t) => t.id_tarjeta)).toEqual([2, 1, 3]);
  });

  it('las pendientes van primero las que más cuestan (menor factor de facilidad)', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1), tarjeta(2), tarjeta(3)]);
    conProgreso({
      1: { factor_facilidad: '2.50', fecha_proximo_repaso: MANANA },
      2: { factor_facilidad: '1.30', fecha_proximo_repaso: EN_UNA_SEMANA },
      3: { factor_facilidad: '2.10', fecha_proximo_repaso: MANANA },
    });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.tarjetas.map((t) => t.id_tarjeta)).toEqual([2, 3, 1]);
  });

  it('con el mismo factor, las pendientes se desempatan por la fecha de repaso más cercana', async () => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1), tarjeta(2)]);
    conProgreso({
      1: { factor_facilidad: '2.50', fecha_proximo_repaso: EN_UNA_SEMANA },
      2: { factor_facilidad: '2.50', fecha_proximo_repaso: MANANA },
    });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.tarjetas.map((t) => t.id_tarjeta)).toEqual([2, 1]);
  });

  it('cada tarjeta con progreso lleva su fila de progreso_estudio', async () => {
    const progreso = { factor_facilidad: '2.50', intervalo_dias: 6, fecha_proximo_repaso: AYER };
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(1)]);
    conProgreso({ 1: progreso });

    const sesion = await EstudioService.iniciarSesion(5);

    expect(sesion.tarjetas[0]).toEqual({ ...tarjeta(1), progreso });
  });
});

describe('EstudioService.registrarValoracion — CA-10.2 (cálculo SM-2 y próxima fecha)', () => {
  const sm2 = { factor_facilidad: 2.6, intervalo_dias: 6, repeticiones: 2 };

  beforeEach(() => {
    EstudioRepository.listarTarjetasDisponibles.mockResolvedValue([tarjeta(9)]);
    SM2Service.calcular.mockReturnValue(sm2);
    ProgresoEstudioRepository.crearOActualizar.mockImplementation(async (datos) => ({ id_progreso: 1, ...datos }));
  });

  it('una tarjeta que no está disponible para la inscripción lanza 404 STUDY_CARD_NOT_AVAILABLE sin guardar', async () => {
    await expect(EstudioService.registrarValoracion(5, 99, 'Buena')).rejects.toMatchObject({
      status: 404,
      code: 'STUDY_CARD_NOT_AVAILABLE',
    });
    expect(SM2Service.calcular).not.toHaveBeenCalled();
    expect(ProgresoEstudioRepository.crearOActualizar).not.toHaveBeenCalled();
  });

  it('pasa a SM-2 el progreso anterior y la valoración', async () => {
    conProgreso({ 9: { factor_facilidad: '2.50', intervalo_dias: 1, repeticiones: 1 } });

    await EstudioService.registrarValoracion(5, 9, 'Buena');

    expect(SM2Service.calcular).toHaveBeenCalledWith({
      factor_facilidad: '2.50',
      intervalo_dias: 1,
      repeticiones: 1,
      valoracion: 'Buena',
    });
  });

  it('la primera valoración de una tarjeta llama a SM-2 sin progreso anterior', async () => {
    await EstudioService.registrarValoracion(5, 9, 'Fácil');

    expect(SM2Service.calcular).toHaveBeenCalledWith({
      factor_facilidad: undefined,
      intervalo_dias: undefined,
      repeticiones: undefined,
      valoracion: 'Fácil',
    });
  });

  it('guarda el resultado de SM-2 con la fecha del repaso y la próxima fecha a intervalo_dias', async () => {
    const proxima = new Date(AHORA);
    proxima.setDate(proxima.getDate() + sm2.intervalo_dias);

    const progreso = await EstudioService.registrarValoracion(5, 9, 'Buena');

    expect(ProgresoEstudioRepository.crearOActualizar).toHaveBeenCalledWith({
      inscripcion_id: 5,
      tarjeta_id: 9,
      factor_facilidad: 2.6,
      intervalo_dias: 6,
      repeticiones: 2,
      ultima_valoracion: 'Buena',
      fecha_ultimo_repaso: AHORA,
      fecha_proximo_repaso: proxima,
    });
    expect(progreso).toMatchObject({ id_progreso: 1, intervalo_dias: 6 });
  });

  it('"Repetir" (intervalo de 1 día) programa el repaso para mañana', async () => {
    SM2Service.calcular.mockReturnValue({ factor_facilidad: 1.96, intervalo_dias: 1, repeticiones: 0 });

    await EstudioService.registrarValoracion(5, 9, 'Repetir');

    const { fecha_proximo_repaso, ultima_valoracion } = ProgresoEstudioRepository.crearOActualizar.mock.calls[0][0];
    const manana = new Date(AHORA);
    manana.setDate(manana.getDate() + 1);
    expect(fecha_proximo_repaso).toEqual(manana);
    expect(ultima_valoracion).toBe('Repetir');
  });

  it('acepta el id de la tarjeta como texto numérico al comprobar que está disponible', async () => {
    await expect(EstudioService.registrarValoracion(5, '9', 'Buena')).resolves.toBeDefined();
    expect(ProgresoEstudioRepository.obtenerPorInscripcionYTarjeta).toHaveBeenCalledWith(5, '9');
  });

  it('propaga el 400 STUDY_INVALID_RATING de SM-2 sin guardar', async () => {
    SM2Service.calcular.mockImplementation(() => {
      throw Object.assign(new Error('Valoración inválida'), { status: 400, code: 'STUDY_INVALID_RATING' });
    });

    await expect(EstudioService.registrarValoracion(5, 9, 'Excelente')).rejects.toMatchObject({
      status: 400,
      code: 'STUDY_INVALID_RATING',
    });
    expect(ProgresoEstudioRepository.crearOActualizar).not.toHaveBeenCalled();
  });
});
