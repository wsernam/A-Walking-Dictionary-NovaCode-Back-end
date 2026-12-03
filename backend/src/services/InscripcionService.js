/**
 * @file InscripcionService.js
 * @brief HU-014 (HU-5.3): inscripción de estudiantes en un curso, por código de acceso
 * (CA-14.1) o por asignación directa de la docente con el correo del estudiante (CA-14.2).
 */

import { randomInt } from 'node:crypto';
import { CursoRepository } from '../repositories/CursoRepository.js';
import { UsuarioRepository } from '../repositories/UsuarioRepository.js';
import { InscripcionRepository } from '../repositories/InscripcionRepository.js';

/**
 * @brief Genera un código de acceso de 8 caracteres (sin 0, O, 1 ni I, que se confunden).
 *
 * Auditoría OWASP H-11: el código da acceso al curso, así que se genera con aleatoriedad
 * criptográfica (node:crypto) y no con Math.random, que es predecible.
 * @return {string} El código.
 */
function generarCodigo() {
  const caracteres = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let codigo = '';

  for (let i = 0; i < 8; i++) {
    const posicion = randomInt(caracteres.length);
    codigo += caracteres[posicion];
  }

  return codigo;
}

export const InscripcionService = {

  /**
   * @brief CA-14.1: genera un código de acceso único para un curso y lo guarda (reemplaza el
   * anterior). Si el código ya lo tiene otro curso, genera otro.
   * @param {number} id_curso - Id del curso.
   * @return {Promise<Object>} { id_curso, codigo_acceso }.
   * @throws {Error} 404 COURSE_NOT_FOUND si el curso no existe.
   */
  async generarCodigoAcceso(id_curso) {
    const curso = await CursoRepository.obtenerPorId(id_curso);

    if (!curso) {
      const error = new Error('Curso no encontrado');
      error.status = 404;
      error.code = 'COURSE_NOT_FOUND';
      throw error;
    }

    let codigo;
    let codigoExiste;

    do {
      codigo = generarCodigo();
      codigoExiste = await CursoRepository.obtenerPorCodigoAcceso(codigo);
    } while (codigoExiste);

    const cursoActualizado = await CursoRepository.guardarCodigoAcceso(
      id_curso,
      codigo
    );

    return {
      id_curso: cursoActualizado.id_curso,
      codigo_acceso: cursoActualizado.codigo_acceso,
    };
  },

  /**
   * @brief CA-14.1: inscribe un estudiante mediante código de acceso (inscripción 'activa').
   * @param {number} estudiante_id - id_usuario del estudiante (del token).
   * @param {string} codigo_acceso - Código que le compartió la docente.
   * @return {Promise<Inscripcion>} La inscripción creada.
   * @throws {Error} 404 STUDENT_NOT_FOUND, 400 USER_NOT_STUDENT si el usuario no es estudiante,
   * 404 ENROLL_INVALID_CODE si ningún curso tiene ese código, o 409 ENROLL_ALREADY_ENROLLED.
   */
  async inscribirsePorCodigo(estudiante_id, codigo_acceso) {

    const estudiante = await UsuarioRepository.obtenerPorId(estudiante_id);

    if (!estudiante) {
      const error = new Error('Estudiante no encontrado');
      error.status = 404;
      error.code = 'STUDENT_NOT_FOUND';
      throw error;
    }

    if (estudiante.rol.toLowerCase() !== 'estudiante') {
      const error = new Error('El usuario no tiene rol de estudiante');
      error.status = 400;
      error.code = 'USER_NOT_STUDENT';
      throw error;
    }

    const curso = await CursoRepository.obtenerPorCodigoAcceso(
      codigo_acceso
    );

    if (!curso) {
      const error = new Error('Código de acceso inválido');
      error.status = 404;
      error.code = 'ENROLL_INVALID_CODE';
      throw error;
    }

    const inscripcionExistente =
      await InscripcionRepository.obtenerPorCursoYEstudiante(
        curso.id_curso,
        estudiante_id
      );

    if (inscripcionExistente) {
      const error = new Error('El estudiante ya está inscrito en este curso');
      error.status = 409;
      error.code = 'ENROLL_ALREADY_ENROLLED';
      throw error;
    }

    return InscripcionRepository.crear({
      curso_id: curso.id_curso,
      estudiante_id,
      fecha_inscripcion: new Date(),
      estado: 'activa',
    });
  },

  /**
   * @brief CA-14.2: la docente asigna directamente un estudiante a un curso mediante su correo
   * (inscripción 'activa').
   * @param {number} id_curso - Id del curso.
   * @param {string} email - Correo del estudiante (ya registrado en la plataforma).
   * @return {Promise<Inscripcion>} La inscripción creada.
   * @throws {Error} 404 COURSE_NOT_FOUND, 404 STUDENT_NOT_FOUND, 400 USER_NOT_STUDENT o
   * 409 ENROLL_ALREADY_ENROLLED.
   */
  async asignarPorCorreo(id_curso, email) {

    const curso = await CursoRepository.obtenerPorId(id_curso);

    if (!curso) {
      const error = new Error('Curso no encontrado');
      error.status = 404;
      error.code = 'COURSE_NOT_FOUND';
      throw error;
    }

    const estudiante = await UsuarioRepository.obtenerPorEmail(email);

    if (!estudiante) {
      const error = new Error('Estudiante no encontrado');
      error.status = 404;
      error.code = 'STUDENT_NOT_FOUND';
      throw error;
    }

    if (estudiante.rol.toLowerCase() !== 'estudiante') {
      const error = new Error('El usuario no tiene rol de estudiante');
      error.status = 400;
      error.code = 'USER_NOT_STUDENT';
      throw error;
    }

    const inscripcionExistente =
      await InscripcionRepository.obtenerPorCursoYEstudiante(
        id_curso,
        estudiante.id_usuario
      );

    if (inscripcionExistente) {
      const error = new Error('El estudiante ya está inscrito en este curso');
      error.status = 409;
      error.code = 'ENROLL_ALREADY_ENROLLED';
      throw error;
    }

    return InscripcionRepository.crear({
      curso_id: id_curso,
      estudiante_id: estudiante.id_usuario,
      fecha_inscripcion: new Date(),
      estado: 'activa',
    });
  },
};