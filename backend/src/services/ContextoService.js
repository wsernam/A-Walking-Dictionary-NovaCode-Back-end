/**
 * @file ContextoService.js
 * @brief HU-2.2: asignación de etiquetas de contexto cultural (registro y variante regional) a
 * tarjetas, individualmente (CA-2.2.1) o en bloque por mazo (CA-2.2.2).
 *
 * Endpoints relacionados: PUT /api/v1/cards/:id/context, PATCH /api/v1/decks/:id/default-variant
 * Almacenamiento: tabla etiqueta_contexto
 */

import { TarjetaRepository } from '../repositories/TarjetaRepository.js';
import { EtiquetaContextoRepository } from '../repositories/EtiquetaContextoRepository.js';

/** @brief Valores aceptados para la etiqueta de registro (se comparan en minúsculas). */
const REGISTROS_PERMITIDOS = ['formal',  'informal',  'slang',  'coloquial',  'anticuado'];

/** @brief Valores aceptados para la variante regional (se comparan en minúsculas). */
const VARIANTES_PERMITIDAS = ['británico',  'nigeriano',  'jamaicano',  'inglés ghanés',  'estadounidense'];

/**
 * @brief Comprueba que el registro sea uno de REGISTROS_PERMITIDOS. Vacío no se valida.
 * @param {string} [registro] - Registro enviado por la docente.
 * @throws {Error} status 400 CONTEXT_INVALID_REGISTER si no es un valor permitido.
 */
function validarRegistro(registro) {
  if (registro && !REGISTROS_PERMITIDOS.includes(registro.toLowerCase())) {
    const error = new Error(
      'Registro inválido. Valores permitidos: formal, informal, slang, coloquial, anticuado'
    );
    error.status = 400;
    error.code = 'CONTEXT_INVALID_REGISTER';
    throw error;
  }
}

/**
 * @brief Comprueba que la variante regional sea una de VARIANTES_PERMITIDAS. Vacía no se valida.
 * @param {string} [variante] - Variante enviada por la docente.
 * @throws {Error} status 400 CONTEXT_INVALID_VARIANT si no es un valor permitido.
 */
function validarVarianteRegional(variante) {
  if (variante && !VARIANTES_PERMITIDAS.includes(variante.toLowerCase())) {
    const error = new Error('Variante regional inválida');
    error.status = 400;
    error.code = 'CONTEXT_INVALID_VARIANT';
    throw error;
  }
}

export const ContextoService = {
  /**
   * @brief CA-2.2.1: Selección de registro y variante regional para UNA tarjeta.
   *
   * BUG CORREGIDO: antes esta función creaba la etiqueta de variante_regional ANTES de
   * validar si el valor era válido — un valor inválido quedaba guardado en la base de datos
   * antes de que se lanzara el error 400. Ahora se valida todo primero, y solo si pasa la
   * validación se borran las etiquetas anteriores y se crean las nuevas.
   *
   * @param {number} tarjeta_id - Id de la tarjeta.
   * @param {Object} datos - registro y/o variante_regional (al menos uno).
   * @return {Promise<Object[]>} Las etiquetas creadas.
   * @throws {Error} 404 CARD_NOT_FOUND si la tarjeta no existe, 400 CONTEXT_EMPTY si no llega
   * ninguna etiqueta, o 400 si algún valor no está permitido.
   */
  async actualizarContexto(tarjeta_id, datos) {
    const tarjeta = await TarjetaRepository.obtenerPorId(tarjeta_id);

    if (!tarjeta) {
      const error = new Error('Tarjeta no encontrada');
      error.status = 404;
      error.code = 'CARD_NOT_FOUND';
      throw error;
    }

    if (!datos.registro && !datos.variante_regional) {
      const error = new Error('Debe proporcionar al menos una etiqueta de contexto');
      error.status = 400;
      error.code = 'CONTEXT_EMPTY';
      throw error;
    }

    // Validar ANTES de tocar la base de datos.
    validarRegistro(datos.registro);
    validarVarianteRegional(datos.variante_regional);

    const etiquetas = [];

    if (datos.registro) {
      await EtiquetaContextoRepository.eliminarPorTarjetaYTipo(tarjeta_id, 'registro');
      etiquetas.push(
        await EtiquetaContextoRepository.crear({
          tarjeta_id,
          tipo: 'registro',
          valor: datos.registro,
        })
      );
    }

    if (datos.variante_regional) {
      await EtiquetaContextoRepository.eliminarPorTarjetaYTipo(tarjeta_id, 'variante_regional');
      etiquetas.push(
        await EtiquetaContextoRepository.crear({
          tarjeta_id,
          tipo: 'variante_regional',
          valor: datos.variante_regional,
        })
      );
    }

    return etiquetas;
  },

  /**
   * @brief CA-2.2.2: Asignación masiva por mazo.
   * Dado que la docente configura la variante regional a nivel del mazo curricular, cuando
   * guarda los cambios del mazo, todas las tarjetas de dicho mazo heredan automáticamente esa
   * etiqueta dialectal como valor predeterminado.
   *
   * Decisión de implementación: "heredar" se interpreta como sobrescribir la etiqueta
   * 'variante_regional' de TODAS las tarjetas del mazo con el nuevo valor por defecto (no se
   * dejan intactas las que ya tenían una asignada individualmente) — el DER/CA no especifica
   * un mecanismo de "no pisar si ya existe", así que se optó por la lectura más literal:
   * el valor del mazo pasa a ser el valor de todas sus tarjetas.
   *
   * @param {number} mazo_id - Id del mazo cuya variante regional por defecto se actualizó.
   * @param {string} variante_regional - Nuevo valor por defecto (debe ser una de las permitidas).
   * @return {Promise<number>} Cantidad de tarjetas actualizadas.
   */
  async aplicarVarianteRegionalPorMazo(mazo_id, variante_regional) {
    validarVarianteRegional(variante_regional);

    const tarjetas = await TarjetaRepository.listarPorMazo(mazo_id);

    for (const tarjeta of tarjetas) {
      await EtiquetaContextoRepository.eliminarPorTarjetaYTipo(tarjeta.id_tarjeta, 'variante_regional');
      await EtiquetaContextoRepository.crear({
        tarjeta_id: tarjeta.id_tarjeta,
        tipo: 'variante_regional',
        valor: variante_regional,
      });
    }

    return tarjetas.length;
  },
};
