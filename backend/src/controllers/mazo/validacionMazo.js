/**
 * @file validacionMazo.js
 * @brief HU-1.1 (CA-1.1.1, CA-1.1.2): validaciones de MazoController.crear() y
 * MazoController.actualizar() (campos obligatorios, tipos y longitudes del DER). Extraído de
 * MazoController.js sin cambiar el comportamiento.
 *
 * Las funciones de validación devuelven `{ status, body }` con la respuesta 400 a enviar, o null
 * si los datos son válidos.
 */

import { esFechaValida, esIdValido } from '../../utils/validacion.js';

/**
 * @brief Valida el body de POST /decks: campos obligatorios (CA-1.1.2 y columnas NOT NULL del
 * DER), tipos, ids, fechas y longitudes máximas.
 * @param {Object} cuerpo - req.body.
 * @param {*} docente_id - Docente del mazo (del token, o del body con DISABLE_AUTH).
 * @return {?{status:number, body:Object}} Respuesta 400 a enviar, o null si el body es válido.
 */
export function validarMazoNuevo(cuerpo, docente_id) {
  const {
    curso_id,
    nombre_lectura,
    semana,
    autor,
    variante_regional_predeterminada,
    fecha_apertura,
    fecha_cierre,
  } = cuerpo;

  // CA-1.1.2: nombre de la lectura y semana son obligatorios.
  // autor, docente_id, fecha_apertura y fecha_cierre también son NOT NULL en el DER
  // (init.sql) y el cliente debe enviarlos, si no el INSERT fallaría con 500.
  const camposFaltantes = [];
  // curso_id también es NOT NULL en el DER (D-09); sin esta validación el INSERT respondía 500.
  if (curso_id === undefined || curso_id === null || curso_id === '') camposFaltantes.push('curso_id');
  if (!nombre_lectura) camposFaltantes.push('nombre_lectura');
  if (semana === undefined || semana === null || semana === '') camposFaltantes.push('semana');
  if (!autor) camposFaltantes.push('autor');
  if (docente_id === undefined || docente_id === null || docente_id === '') camposFaltantes.push('docente_id');
  if (!fecha_apertura) camposFaltantes.push('fecha_apertura');
  if (!fecha_cierre) camposFaltantes.push('fecha_cierre');
  if (camposFaltantes.length > 0) {
    return {
      status: 400,
      body: {
        error: `Los siguientes campos son obligatorios: ${camposFaltantes.join(', ')}`,
        code: 'REQUIRED_FIELDS_MISSING',
      },
    };
  }

  if (
    typeof nombre_lectura !== 'string' ||
    typeof autor !== 'string' ||
    typeof fecha_apertura !== 'string' ||
    typeof fecha_cierre !== 'string'
  ) {
    return {
      status: 400,
      body: {
        error: 'Los campos de texto y fecha deben tener el tipo esperado',
        code: 'INVALID_FIELD_TYPE',
      },
    };
  }
  if (
    !Number.isSafeInteger(semana) ||
    semana < 1 ||
    semana > 2147483647
  ) {
    return {
      status: 400,
      body: {
        error: 'semana debe ser un entero positivo valido',
        code: 'INVALID_FIELD_TYPE',
      },
    };
  }
  if (!esIdValido(curso_id)) {
    return { status: 400, body: { error: 'curso_id debe ser un entero positivo valido', code: 'INVALID_ID' } };
  }
  if (!esFechaValida(fecha_apertura) || !esFechaValida(fecha_cierre)) {
    return {
      status: 400,
      body: {
        error: 'fecha_apertura y fecha_cierre deben ser fechas validas (AAAA-MM-DD)',
        code: 'INVALID_FIELD_TYPE',
      },
    };
  }
  if (
    variante_regional_predeterminada !== undefined &&
    variante_regional_predeterminada !== null &&
    typeof variante_regional_predeterminada !== 'string'
  ) {
    return {
      status: 400,
      body: {
        error: 'variante_regional_predeterminada debe ser una cadena de texto',
        code: 'INVALID_FIELD_TYPE',
      },
    };
  }

  // Longitud máxima según el DER: nombre_lectura varchar(200), autor varchar(150),
  // variante_regional_predeterminada varchar(100). "estado" no se valida aquí porque
  // MazoController.crear lo fuerza a 'abierto', no lo recibe del cliente.
  const erroresLongitud = [];
  if (nombre_lectura.length > 200) {
    erroresLongitud.push(
      `El campo nombre_lectura no puede superar 200 caracteres (tiene ${nombre_lectura.length} caracteres).`
    );
  }
  if (autor.length > 150) {
    erroresLongitud.push(
      `El campo autor no puede superar 150 caracteres (tiene ${autor.length} caracteres).`
    );
  }
  if (variante_regional_predeterminada && variante_regional_predeterminada.length > 100) {
    erroresLongitud.push(
      `El campo variante_regional_predeterminada no puede superar 100 caracteres (tiene ${variante_regional_predeterminada.length} caracteres).`
    );
  }
  if (erroresLongitud.length > 0) {
    return { status: 400, body: { error: erroresLongitud.join(' '), code: 'FIELD_TOO_LONG' } };
  }

  return null;
}

/**
 * @brief PUT /decks/:id: mezcla los campos editables del body con el mazo actual, así un body
 * incompleto no deja columnas en null. curso_id, docente_id, estado y fecha_creacion se conservan.
 * @param {Object} mazoActual - Mazo guardado.
 * @param {Object} cuerpo - req.body.
 * @return {Object} Datos completos del mazo a guardar.
 */
export function mezclarCamposEditables(mazoActual, cuerpo) {
  const CAMPOS_EDITABLES = [
    'nombre_lectura',
    'autor',
    'semana',
    'variante_regional_predeterminada',
    'fecha_apertura',
    'fecha_cierre',
  ];
  const datos = { ...mazoActual };
  for (const campo of CAMPOS_EDITABLES) {
    if (cuerpo[campo] !== undefined) datos[campo] = cuerpo[campo];
  }
  return datos;
}

/**
 * @brief PUT /decks/:id: valida los datos ya mezclados (CA-1.1.2 y longitudes del DER).
 * @param {Object} datos - Resultado de mezclarCamposEditables().
 * @return {?{status:number, body:Object}} Respuesta 400 a enviar, o null si los datos son válidos.
 */
export function validarMazoEditado(datos) {
  // CA-1.1.2: nombre de la lectura y semana (y autor, NOT NULL en el DER) obligatorios.
  const camposFaltantes = [];
  if (!datos.nombre_lectura) camposFaltantes.push('nombre_lectura');
  if (datos.semana === undefined || datos.semana === null || datos.semana === '') camposFaltantes.push('semana');
  if (!datos.autor) camposFaltantes.push('autor');
  if (!datos.fecha_apertura) camposFaltantes.push('fecha_apertura');
  if (!datos.fecha_cierre) camposFaltantes.push('fecha_cierre');
  if (camposFaltantes.length > 0) {
    return {
      status: 400,
      body: {
        error: `Los siguientes campos son obligatorios: ${camposFaltantes.join(', ')}`,
        code: 'REQUIRED_FIELDS_MISSING',
      },
    };
  }

  const erroresLongitud = [];
  if (String(datos.nombre_lectura).length > 200) {
    erroresLongitud.push('El campo nombre_lectura no puede superar 200 caracteres.');
  }
  if (String(datos.autor).length > 150) {
    erroresLongitud.push('El campo autor no puede superar 150 caracteres.');
  }
  if (
    datos.variante_regional_predeterminada &&
    String(datos.variante_regional_predeterminada).length > 100
  ) {
    erroresLongitud.push('El campo variante_regional_predeterminada no puede superar 100 caracteres.');
  }
  if (erroresLongitud.length > 0) {
    return { status: 400, body: { error: erroresLongitud.join(' '), code: 'FIELD_TOO_LONG' } };
  }

  return null;
}
