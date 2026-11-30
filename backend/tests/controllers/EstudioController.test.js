// Pruebas unitarias de src/controllers/EstudioController.js (HU-010 / HU-4.1): validación de ids que
// agregó el arreglo del fuzzing con Schemathesis, campos obligatorios, propietario (OWASP H-03) y errores.
// EstudioService e InscripcionRepository se simulan: no hay base de datos.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EstudioController } from '../../src/controllers/EstudioController.js';
import { EstudioService } from '../../src/services/EstudioService.js';
import { InscripcionRepository } from '../../src/repositories/InscripcionRepository.js';
import { llamar, estudiante } from '../helpers/http.js';

vi.mock('../../src/services/EstudioService.js', () => ({
  EstudioService: { iniciarSesion: vi.fn(), registrarValoracion: vi.fn() },
}));
vi.mock('../../src/repositories/InscripcionRepository.js', () => ({
  InscripcionRepository: { obtenerPorId: vi.fn() },
}));

beforeEach(() => {
  vi.stubEnv('DISABLE_AUTH', 'false');
  InscripcionRepository.obtenerPorId.mockResolvedValue({ id_inscripcion: 5, estudiante_id: estudiante.id_usuario });
  EstudioService.iniciarSesion.mockResolvedValue({ tarjetas: [] });
  EstudioService.registrarValoracion.mockResolvedValue({ intervalo_dias: 1 });
});

describe('EstudioController.iniciarSesion — CA-4.1.1', () => {
  it('inicia la sesión de la inscripción propia', async () => {
    const { status } = await llamar(EstudioController, 'iniciarSesion', { body: { inscripcion_id: 5 }, usuario: estudiante });
    expect(status).toBe(200);
    expect(EstudioService.iniciarSesion).toHaveBeenCalledWith(5);
  });

  // Fuzzing Schemathesis (estudiante): un decimal o un número fuera del rango de INT llegaba a
  // PostgreSQL y respondía 500.
  it.each([2.5890419884777833e-42, -12740959744381226, 2147483648, 'abc'])(
    'rechaza con 400 INVALID_ID un inscripcion_id = %s sin consultar la base de datos',
    async (valor) => {
      const { status, body } = await llamar(EstudioController, 'iniciarSesion', {
        body: { inscripcion_id: valor },
        usuario: estudiante,
      });
      expect(status).toBe(400);
      expect(body.code).toBe('INVALID_ID');
      expect(InscripcionRepository.obtenerPorId).not.toHaveBeenCalled();
    }
  );

  it('acepta el id como texto numérico, como antes', async () => {
    expect((await llamar(EstudioController, 'iniciarSesion', { body: { inscripcion_id: '5' }, usuario: estudiante })).status).toBe(200);
  });

  it('sin inscripcion_id responde 400 REQUIRED_FIELDS_MISSING', async () => {
    const { status, body } = await llamar(EstudioController, 'iniciarSesion', { body: {}, usuario: estudiante });
    expect(status).toBe(400);
    expect(body.code).toBe('REQUIRED_FIELDS_MISSING');
  });

  it('una inscripción ajena responde 403 ENROLLMENT_FORBIDDEN', async () => {
    InscripcionRepository.obtenerPorId.mockResolvedValue({ id_inscripcion: 5, estudiante_id: 99 });
    const { status, body } = await llamar(EstudioController, 'iniciarSesion', { body: { inscripcion_id: 5 }, usuario: estudiante });
    expect(status).toBe(403);
    expect(body.code).toBe('ENROLLMENT_FORBIDDEN');
  });
});

describe('EstudioController.registrarValoracion — CA-4.1.2', () => {
  const valido = { inscripcion_id: 5, tarjeta_id: 9, valoracion: 'Buena' };

  it('registra la valoración de una inscripción propia', async () => {
    const { status } = await llamar(EstudioController, 'registrarValoracion', { body: valido, usuario: estudiante });
    expect(status).toBe(200);
    expect(EstudioService.registrarValoracion).toHaveBeenCalledWith(5, 9, 'Buena');
  });

  it.each([
    ['inscripcion_id', -12740959744381226],
    ['inscripcion_id', 1.5],
    ['tarjeta_id', 2147483648],
    ['tarjeta_id', -3],
  ])('rechaza con 400 INVALID_ID un %s = %s', async (campo, valor) => {
    const { status, body } = await llamar(EstudioController, 'registrarValoracion', {
      body: { ...valido, [campo]: valor },
      usuario: estudiante,
    });
    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_ID');
    expect(EstudioService.registrarValoracion).not.toHaveBeenCalled();
  });

  it('acepta los ids como texto numérico y los pasa al servicio como número', async () => {
    const { status } = await llamar(EstudioController, 'registrarValoracion', {
      body: { inscripcion_id: '5', tarjeta_id: '9', valoracion: 'Fácil' },
      usuario: estudiante,
    });
    expect(status).toBe(200);
    expect(EstudioService.registrarValoracion).toHaveBeenCalledWith(5, 9, 'Fácil');
  });

  it.each(['inscripcion_id', 'tarjeta_id', 'valoracion'])(
    'sin %s responde 400 REQUIRED_FIELDS_MISSING sin consultar',
    async (campo) => {
      const body = { ...valido };
      delete body[campo];
      const respuesta = await llamar(EstudioController, 'registrarValoracion', { body, usuario: estudiante });
      expect(respuesta.status).toBe(400);
      expect(respuesta.body.code).toBe('REQUIRED_FIELDS_MISSING');
      expect(InscripcionRepository.obtenerPorId).not.toHaveBeenCalled();
      expect(EstudioService.registrarValoracion).not.toHaveBeenCalled();
    }
  );

  it('una inscripción ajena responde 403 ENROLLMENT_FORBIDDEN sin registrar (CA-5.4.2, OWASP H-03)', async () => {
    InscripcionRepository.obtenerPorId.mockResolvedValue({ id_inscripcion: 5, estudiante_id: 99 });
    const { status, body } = await llamar(EstudioController, 'registrarValoracion', { body: valido, usuario: estudiante });
    expect(status).toBe(403);
    expect(body.code).toBe('ENROLLMENT_FORBIDDEN');
    expect(EstudioService.registrarValoracion).not.toHaveBeenCalled();
  });

  it('una inscripción inexistente responde 403 igual que una ajena, para no revelar qué ids existen', async () => {
    InscripcionRepository.obtenerPorId.mockResolvedValue(null);
    const { status, body } = await llamar(EstudioController, 'registrarValoracion', { body: valido, usuario: estudiante });
    expect(status).toBe(403);
    expect(body.code).toBe('ENROLLMENT_FORBIDDEN');
  });

  it('propaga el status y el código del error del servicio (CA-4.1.2)', async () => {
    EstudioService.registrarValoracion.mockRejectedValue(
      Object.assign(new Error('Valoración inválida'), { status: 400, code: 'STUDY_INVALID_RATING' })
    );
    const { status, body } = await llamar(EstudioController, 'registrarValoracion', { body: valido, usuario: estudiante });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'Valoración inválida', code: 'STUDY_INVALID_RATING' });
  });

  it('un error sin status responde 500', async () => {
    EstudioService.registrarValoracion.mockRejectedValue(new Error('BD caída'));
    const { status } = await llamar(EstudioController, 'registrarValoracion', { body: valido, usuario: estudiante });
    expect(status).toBe(500);
  });

  it('con DISABLE_AUTH=true (solo desarrollo local) no comprueba el propietario', async () => {
    vi.stubEnv('DISABLE_AUTH', 'true');
    const { status } = await llamar(EstudioController, 'registrarValoracion', { body: valido });
    expect(status).toBe(200);
    expect(InscripcionRepository.obtenerPorId).not.toHaveBeenCalled();
  });
});

describe('EstudioController.iniciarSesion — errores y propietario', () => {
  it('propaga el status y el código del error del servicio (inscripción inactiva)', async () => {
    EstudioService.iniciarSesion.mockRejectedValue(
      Object.assign(new Error('La inscripción no está activa'), { status: 400, code: 'ENROLLMENT_INACTIVE' })
    );
    const { status, body } = await llamar(EstudioController, 'iniciarSesion', { body: { inscripcion_id: 5 }, usuario: estudiante });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'La inscripción no está activa', code: 'ENROLLMENT_INACTIVE' });
  });

  it('un error sin status responde 500', async () => {
    EstudioService.iniciarSesion.mockRejectedValue(new Error('BD caída'));
    const { status } = await llamar(EstudioController, 'iniciarSesion', { body: { inscripcion_id: 5 }, usuario: estudiante });
    expect(status).toBe(500);
  });

  it('una inscripción inexistente responde 403 ENROLLMENT_FORBIDDEN sin iniciar la sesión', async () => {
    InscripcionRepository.obtenerPorId.mockResolvedValue(null);
    const { status, body } = await llamar(EstudioController, 'iniciarSesion', { body: { inscripcion_id: 5 }, usuario: estudiante });
    expect(status).toBe(403);
    expect(body.code).toBe('ENROLLMENT_FORBIDDEN');
    expect(EstudioService.iniciarSesion).not.toHaveBeenCalled();
  });

  it('con DISABLE_AUTH=true (solo desarrollo local) no comprueba el propietario', async () => {
    vi.stubEnv('DISABLE_AUTH', 'true');
    const { status } = await llamar(EstudioController, 'iniciarSesion', { body: { inscripcion_id: 5 } });
    expect(status).toBe(200);
    expect(InscripcionRepository.obtenerPorId).not.toHaveBeenCalled();
  });
});
