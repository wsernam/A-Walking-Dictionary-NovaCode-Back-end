/**
 * @file registroTarjeta.js
 * @brief HU-1.2 y HU-1.3: pasos de TarjetaController.crear() y TarjetaController.checkDuplicate()
 * (autor del aporte, validación de campos, registro de la tarjeta o del aporte adicional y
 * aviso de palabra ya enviada). Extraído de TarjetaController.js sin cambiar el comportamiento.
 *
 * Las funciones que pueden rechazar la petición devuelven `{ status, body }` con la respuesta de
 * error (o null si todo está bien) para que el controlador la envíe tal cual.
 */

import { TarjetaRepository } from '../../repositories/TarjetaRepository.js';
import { MazoRepository } from '../../repositories/MazoRepository.js';
import { AporteRepository } from '../../repositories/AporteRepository.js';
import { InscripcionRepository } from '../../repositories/InscripcionRepository.js';
import { authDeshabilitado } from '../../middleware/autenticacionMiddleware.js';
import { DeduplicacionService } from '../../services/DeduplicacionService.js';

/**
 * @brief CA-1.2.1: obtiene la inscripción que firma el aporte. Se busca con el usuario del token,
 * no se toma del body, para que nadie aporte a nombre de otro ni en un curso ajeno. Con
 * DISABLE_AUTH no hay usuario real, así que solo en ese modo de desarrollo se usa
 * inscripcion_id del body.
 * @param {import('express').Request} req - Petición (req.usuario con la sesión).
 * @param {Object} mazo - Mazo al que se aporta (usa mazo.curso_id).
 * @param {*} inscripcion_id - inscripcion_id del body (solo con DISABLE_AUTH).
 * @return {Promise<Object>} { inscripcionId } con la inscripción encontrada, o
 * { rechazo: { status, body } } con la respuesta de error a enviar.
 */
export async function resolverInscripcionAutora(req, mazo, inscripcion_id) {
  if (authDeshabilitado()) {
    if (!inscripcion_id) {
      return { rechazo: { status: 400, body: { error: 'inscripcion_id es obligatorio', code: 'REQUIRED_FIELDS_MISSING' } } };
    }
    return { inscripcionId: inscripcion_id };
  }
  const inscripcion = await InscripcionRepository.obtenerPorCursoYEstudiante(mazo.curso_id, req.usuario.id_usuario);
  if (!inscripcion || inscripcion.estado !== 'activa') {
    return {
      rechazo: {
        status: 403,
        body: {
          error: 'No estás inscrito en el curso de este mazo, así que no puedes registrar palabras en él.',
          code: 'DECK_NOT_ENROLLED',
        },
      },
    };
  }
  return { inscripcionId: inscripcion.id_inscripcion };
}

/**
 * @brief CA-1.2.2: valida los campos de una palabra nueva: palabra/traduccion/definicion
 * obligatorios, ejemplo máx. 150 caracteres, longitudes del DER y tipo de `palabra`.
 * @param {Object} campos - { palabra, traduccion, definicion, ejemplo } del body.
 * @return {?{status:number, body:Object}} Respuesta 400 a enviar, o null si los campos son válidos.
 */
export function validarCamposPalabra({ palabra, traduccion, definicion, ejemplo }) {
  const camposFaltantes = [];
  if (!palabra) camposFaltantes.push('palabra');
  if (!traduccion) camposFaltantes.push('traduccion');
  if (!definicion) camposFaltantes.push('definicion');
  if (camposFaltantes.length > 0) {
    return {
      status: 400,
      body: { error: `Los siguientes campos son obligatorios: ${camposFaltantes.join(', ')}`, code: 'REQUIRED_FIELDS_MISSING' },
    };
  }
  if (ejemplo && ejemplo.length > 150) {
    return { status: 400, body: { error: 'El ejemplo no puede superar los 150 caracteres', code: 'FIELD_TOO_LONG' } };
  }

  // Longitud máxima según el DER: palabra varchar(150), traduccion varchar(255).
  // "definicion" es text (sin límite en el DER) y "estado" lo fuerza el controlador,
  // así que ninguna de las dos se valida aquí.
  const erroresLongitud = [];
  if (palabra.length > 150) {
    erroresLongitud.push(`El campo palabra no puede superar 150 caracteres (tiene ${palabra.length} caracteres).`);
  }
  if (traduccion.length > 255) {
    erroresLongitud.push(`El campo traduccion no puede superar 255 caracteres (tiene ${traduccion.length} caracteres).`);
  }
  if (erroresLongitud.length > 0) {
    return { status: 400, body: { error: erroresLongitud.join(' '), code: 'FIELD_TOO_LONG' } };
  }

  if (typeof palabra !== 'string') {
    return { status: 400, body: { error: 'palabra debe ser una cadena de texto', code: 'INVALID_FIELD_TYPE' } };
  }
  return null;
}

/**
 * @brief HU-1.3: valida el body de POST /cards/check-duplicate (palabra obligatoria y tipos de
 * palabra, definicion y ejemplo). El mazo_id lo valida el controlador antes.
 * @param {Object} campos - { palabra, definicion, ejemplo } del body.
 * @return {?{status:number, body:Object}} Respuesta 400 a enviar, o null si los campos son válidos.
 */
export function validarCamposVerificacion({ palabra, definicion, ejemplo }) {
  if (!palabra) {
    return { status: 400, body: { error: 'El campo palabra es obligatorio', code: 'REQUIRED_FIELDS_MISSING' } };
  }
  if (typeof palabra !== 'string') {
    return { status: 400, body: { error: 'palabra debe ser una cadena de texto', code: 'INVALID_FIELD_TYPE' } };
  }
  if (typeof definicion !== 'string') {
    return { status: 400, body: { error: 'definicion debe ser una cadena de texto', code: 'INVALID_FIELD_TYPE' } };
  }
  if (ejemplo !== undefined && ejemplo !== null && typeof ejemplo !== 'string') {
    return { status: 400, body: { error: 'ejemplo debe ser una cadena de texto o null', code: 'INVALID_FIELD_TYPE' } };
  }
  return null;
}

/**
 * @brief HU-1.2 y HU-1.3 (pasos c a g de TarjetaController.crear): busca duplicado en el mazo y
 * crea la tarjeta nueva con su aporte 'creada', o solo un aporte 'coautoria' / 'acepcion_nueva'
 * sobre la tarjeta existente.
 * @param {Object} datos - { mazoId, inscripcionId, palabra, traduccion, definicion, ejemplo }.
 * @return {Promise<{status:number, body:Object}>} 201 con { resultado, tarjeta, aporte }, o 409
 * CARD_ALREADY_SUBMITTED si el mismo estudiante ya envió esa palabra en el mazo.
 */
export async function registrarPalabra({ mazoId, inscripcionId, palabra, traduccion, definicion, ejemplo }) {
  const fechaAporte = new Date();

  // c) buscar duplicado en el mazo (HU-1.3)
  const tarjetaExistente = await DeduplicacionService.buscarDuplicado(mazoId, palabra);

  if (!tarjetaExistente) {
    // d) sin duplicado: crea tarjeta nueva "pendiente_revision" + aporte (CA-1.2.1)
    const tarjetaNueva = await TarjetaRepository.crear({
      mazo_id: mazoId,
      palabra: DeduplicacionService.normalizarPalabra(palabra),
      traduccion,
      definicion,
      ejemplo: ejemplo ?? null,
      estado: 'pendiente_revision',
      fecha_creacion: fechaAporte,
      fecha_revision: null,
    });
    const aporte = await AporteRepository.crear({
      tarjeta_id: tarjetaNueva.id_tarjeta,
      inscripcion_id: inscripcionId,
      traduccion_aportada: traduccion,
      definicion_aportada: definicion,
      ejemplo_aportado: ejemplo ?? null,
      tipo_aporte: 'creada',
      fecha_aporte: fechaAporte,
    });
    return { status: 201, body: { resultado: 'creada', tarjeta: tarjetaNueva, aporte } };
  }

  // e.0) si el mismo estudiante ya envió esta palabra en el mazo, no se cuenta de nuevo
  // (ni como coautoría ni como acepción): se rechaza con 409 para que el front se lo advierta.
  if (await AporteRepository.existeDeInscripcionEnTarjeta(tarjetaExistente.id_tarjeta, inscripcionId)) {
    return { status: 409, body: { error: 'Ya enviaste esta palabra en este mazo.', code: 'CARD_ALREADY_SUBMITTED' } };
  }

  // e)/f) hay duplicado: resolver coautoría (CA-1.3.1) vs. acepción adicional (CA-1.3.2).
  // En ambos casos NO se crea una tarjeta nueva -el índice único (mazo_id, palabra) del DER
  // lo impide-; se registra un aporte adicional sobre la tarjeta existente, sin sobrescribirla.
  const resolucion = DeduplicacionService.resolverAporte(tarjetaExistente, definicion, ejemplo ?? null);

  const aporte = await AporteRepository.crear({
    tarjeta_id: tarjetaExistente.id_tarjeta,
    inscripcion_id: inscripcionId,
    traduccion_aportada: traduccion,
    definicion_aportada: definicion,
    ejemplo_aportado: ejemplo ?? null,
    tipo_aporte: resolucion.tipo,
    fecha_aporte: fechaAporte,
  });

  // g) "resultado" le indica al frontend qué aviso mostrar (CA-1.3.4)
  return { status: 201, body: { resultado: resolucion.tipo, tarjeta: tarjetaExistente, aporte } };
}

/**
 * @brief CA-1.3.4: indica si el estudiante de la sesión ya tiene un aporte sobre la tarjeta
 * duplicada (el front le avisa que no se cuenta otra vez). Sin sesión de estudiante inscrito,
 * false.
 * @param {import('express').Request} req - Petición (req.usuario con la sesión, si hay).
 * @param {number} mazoId - Mazo consultado.
 * @param {Object} tarjetaExistente - Tarjeta duplicada encontrada en el mazo.
 * @return {Promise<boolean>}
 */
export async function yaEnviadaPorEstudiante(req, mazoId, tarjetaExistente) {
  if (!req.usuario?.id_usuario) return false;
  const mazo = await MazoRepository.obtenerPorId(mazoId);
  const inscripcion = mazo
    ? await InscripcionRepository.obtenerPorCursoYEstudiante(mazo.curso_id, req.usuario.id_usuario)
    : null;
  if (!inscripcion) return false;
  return AporteRepository.existeDeInscripcionEnTarjeta(tarjetaExistente.id_tarjeta, inscripcion.id_inscripcion);
}
