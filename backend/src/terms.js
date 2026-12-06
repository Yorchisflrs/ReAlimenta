import { fail } from './errors.js';

export const TERMS = {
  version: '2026-12-05',
  title: 'Términos de uso y tratamiento de datos de REAlimenta',
  sections: [
    { title: '1. Para qué sirve REAlimenta', text: 'REAlimenta conecta negocios donantes y entidades beneficiarias para publicar alimentos, coordinar solicitudes y registrar recojos, entregas e incidencias. Cada participante debe proporcionar información verdadera y mantener sus datos de contacto actualizados.' },
    { title: '2. Registro y verificación', text: 'El registro es personal. Debes contar con autorización para representar al negocio o entidad que inscribes. Google puede confirmar tu identidad; los datos del local y la verificación administrativa siguen siendo necesarios para publicar o solicitar donaciones. Conserva en privado tus medios de acceso.' },
    { title: '3. Responsabilidad sobre los alimentos', text: 'El donante declara las características, estado observado, conservación, envase y fechas del alimento. La entidad beneficiaria debe revisar esas condiciones y coordinar los medios de recojo. La plataforma no inspecciona los alimentos, no certifica su inocuidad ni determina su vida útil. Ante dudas sobre su aptitud, no se debe distribuir el alimento y corresponde consultar a personal competente.' },
    { title: '4. Coordinación y seguimiento', text: 'La disponibilidad depende de lo declarado por el donante y de la aceptación de una solicitud. Las partes registran los pasos del recojo y recepción. Los puntos del mapa son referencias para encontrarse; los horarios y tiempos de llegada se coordinan entre las partes. Los problemas deben registrarse como incidencias con una descripción clara.' },
    { title: '5. Datos que se utilizan', text: 'Se usan nombre, correo, teléfono, DNI del representante, datos del negocio o entidad, dirección, punto del mapa y fotos para identificar cuentas, verificar perfiles y coordinar donaciones. Google aporta nombre, correo e identificador de cuenta cuando eliges ese acceso. No solicitamos acceso a tu bandeja de Gmail.' },
    { title: '6. Acceso a la información', text: 'Administración revisa la documentación de verificación. El catálogo muestra los datos de las donaciones a las cuentas habilitadas. El teléfono para coordinar se comparte con la otra parte cuando se acepta el recojo. El DNI no se muestra públicamente. Las acciones relevantes quedan en el historial y la bitácora del sistema.' },
    { title: '7. Consultas y solicitudes sobre tus datos', text: 'Puedes actualizar tus datos desde Mi perfil. Para consultas sobre el uso del sistema o solicitar revisión, corrección o eliminación de información, contacta al equipo administrador mediante la sección Contacto. Evita enviar contraseñas o documentos sensibles en el mensaje.' },
    { title: '8. Aceptación y cambios', text: 'Antes de completar el registro debes leer estos términos y marcar tu aceptación. Se registra la versión aceptada y la fecha del evento. Los cambios posteriores de estos términos se identificarán con una nueva versión.' }
  ]
};

export function requireTerms(body) {
  if (body.acepta_terminos !== true || body.version_terminos !== TERMS.version)
    fail(422, 'TERMS_REQUIRED', 'Lee y acepta los términos vigentes antes de completar el registro.');
}
