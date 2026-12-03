/**
 * @file EstudioController.js
 * @brief HU-010 (HU-4.1): controlador REST del repaso con repetición espaciada (SM-2).
 *
 * Rutas (solo estudiante, ver estudioRoutes.js):
 * - POST /api/v1/study/review-session         → iniciarSesion()
 * - POST /api/v1/study/review-session/review  → registrarValoracion()
 *
 * Valida los ids del body, comprueba que la inscripción sea del estudiante del token
 * (auditoría OWASP H-03) y delega el algoritmo SM-2 en EstudioService.
 */

import { EstudioService } from '../services/EstudioService.js';
import { InscripcionRepository } from '../repositories/InscripcionRepository.js';
import { authDeshabilitado } from '../middleware/autenticacionMiddleware.js';
import { esIdValido } from '../utils/validacion.js';

/**
 * Auditoría OWASP H-03 (A01): comprueba que la inscripción pertenece al usuario del token.
 * Si la inscripción no existe responde igual que si fuera ajena (403), para no revelar qué ids
 * existen. Con DISABLE_AUTH=true (solo desarrollo local) no hay usuario real, así que se omite.
 *
 * @param {import('express').Request} req - Petición (req.usuario con la sesión).
 * @param {number} inscripcionId - Inscripción enviada en el body, ya validada como entero.
 * @return {Promise<boolean>} true si la inscripción es del estudiante del token.
 */
async function esPropietario(req, inscripcionId) {
  if (authDeshabilitado()) return true;
  const inscripcion = await InscripcionRepository.obtenerPorId(inscripcionId);
  return (
    Boolean(inscripcion) &&
    Number(inscripcion.estudiante_id) === Number(req.usuario.id_usuario)
  );
}

export const EstudioController = {
  /**
   * @brief CA-10.1: inicia una sesión de repaso. POST /api/v1/study/review-session
   *
   * @param {import('express').Request} req - req.body.inscripcion_id: inscripción del estudiante
   * en el curso cuyas tarjetas va a repasar.
   * @param {import('express').Response} res - 200 con la sesión que arma EstudioService
   * (tarjetas a repasar), 400 si falta o no es válido inscripcion_id, 403 si la inscripción no es
   * del estudiante del token, o el status del error que lance el servicio.
   */
  async iniciarSesion(req, res) {
    try {
      const { inscripcion_id } = req.body;

      if (!inscripcion_id) {
        return res.status(400).json({
          error: 'El campo inscripcion_id es obligatorio',
          code: 'REQUIRED_FIELDS_MISSING',
        });
      }

      const id = Number(inscripcion_id);

      // Entero entre 1 y 2147483647 (INT de PostgreSQL); antes solo se rechazaba NaN y un
      // decimal o un número fuera de rango llegaba a la base de datos y respondía 500.
      if (!esIdValido(id)) {
        return res.status(400).json({
          error: 'inscripcion_id inválido',
          code: 'INVALID_ID',
        });
      }

      if (!(await esPropietario(req, id))) {
        return res.status(403).json({
          error: 'No tiene permisos sobre esta inscripción',
          code: 'ENROLLMENT_FORBIDDEN',
        });
      }

      const sesion = await EstudioService.iniciarSesion(id);

      return res.status(200).json(sesion);
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message,
        code: error.code,
      });
    }
  },

  /**
   * @brief CA-10.2: guarda la valoración de una tarjeta y recalcula su próximo repaso con SM-2.
   * POST /api/v1/study/review-session/review
   *
   * @param {import('express').Request} req - req.body: inscripcion_id, tarjeta_id y valoracion
   * ("Repetir", "Difícil", "Buena" o "Fácil"; la valida EstudioService).
   * @param {import('express').Response} res - 200 con el progreso SM-2 actualizado de la tarjeta,
   * 400 si falta algún campo o los ids no son válidos, 403 si la inscripción no es del estudiante
   * del token, o el status del error que lance el servicio.
   */
  async registrarValoracion(req, res) {
    try {
      const { inscripcion_id, tarjeta_id, valoracion } = req.body;

      if (!inscripcion_id || !tarjeta_id || !valoracion) {
        return res.status(400).json({
          error:
            'Los campos inscripcion_id, tarjeta_id y valoracion son obligatorios',
          code: 'REQUIRED_FIELDS_MISSING',
        });
      }

      const inscripcionId = Number(inscripcion_id);
      const tarjetaId = Number(tarjeta_id);

      if (!esIdValido(inscripcionId) || !esIdValido(tarjetaId)) {
        return res.status(400).json({
          error: 'inscripcion_id y tarjeta_id deben ser números válidos',
          code: 'INVALID_ID',
        });
      }

      if (!(await esPropietario(req, inscripcionId))) {
        return res.status(403).json({
          error: 'No tiene permisos sobre esta inscripción',
          code: 'ENROLLMENT_FORBIDDEN',
        });
      }

      const progreso = await EstudioService.registrarValoracion(
        inscripcionId,
        tarjetaId,
        valoracion
      );

      return res.status(200).json(progreso);
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message,
        code: error.code,
      });
    }
  },
};