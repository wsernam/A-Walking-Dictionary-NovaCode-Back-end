/**
 * @file limiteAcademicoMiddleware.js
 * @brief Límite de peticiones por IP para rutas académicas de lectura (lo usan mazoRoutes.js y
 * estudianteRoutes.js): 300 peticiones cada 15 minutos; al pasarlo responde 429 RATE_LIMITED.
 */

import rateLimit from 'express-rate-limit';

/**
 * @brief Crea un middleware de límite de peticiones para las rutas académicas.
 * Cada instancia mantiene su propio contador por IP, así cada archivo de rutas tiene el suyo.
 * @return {Function} Middleware de express-rate-limit.
 */
export function crearLimiteAcademico() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'Demasiadas solicitudes. Intenta de nuevo en unos minutos.',
      code: 'RATE_LIMITED',
    },
  });
}