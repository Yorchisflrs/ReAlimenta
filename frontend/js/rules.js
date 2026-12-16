/* Reglas de los formularios para Puno/Perú: filtra lo que se escribe y muestra mensajes claros.
   El servidor vuelve a comprobar lo mismo (server/validation.js); window.REAPuno viene de /js/puno.js. */
(() => {
  const P = window.REAPuno || { PROVINCIAS: {}, TELEFONO: '^(9\\d{8}|051\\d{6})$', NOMBRE: '.*', CORREO_REGISTRO: '.*', DNI: '^\\d{8}$', RUC: '^\\d{11}$', TIPOS_ORGANIZACION: [] };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const PERSON = ['nombre', 'responsable', 'responsable_recojo'];
  const WORDS = ['alimento', 'envase', 'transporte_declarado', 'recipiente_declarado', 'direccion', 'direccion_recojo', 'entidad', 'descripcion', 'observaciones', 'referencia', 'motivo'];
  const letters = value => (value.match(/\p{L}/gu) || []).length;

  // Mensaje de error para un campo (cadena vacía = correcto).
  function problem(el) {
    const value = el.value.trim(), name = el.name;
    if (!value) return '';
    if (name === 'telefono') return new RegExp(P.TELEFONO).test(value.replace(/[\s-]/g, '')) ? '' : 'Escribe un celular de 9 dígitos que empiece con 9 (Ej. 951234567) o un fijo de Puno con su código (Ej. 051365000).';
    if (PERSON.includes(name)) {
      if (!new RegExp(P.NOMBRE).test(value)) return 'Escribe solo letras, sin números ni símbolos.';
      if (value.split(/\s+/).filter(part => letters(part) >= 2).length < 2) return 'Escribe nombre y apellido.';
      return '';
    }
    if (name === 'correo' && el.closest('#register-form, #profile-form')) return new RegExp(P.CORREO_REGISTRO).test(value) ? '' : 'Escribe un correo como usuario@dominio.com, sin ñ, tildes ni espacios.';
    if (name === 'correo') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? '' : 'Escribe un correo válido, Ej. nombre@gmail.com.';
    if (name === 'contrasena' && el.autocomplete === 'new-password') return value.length >= 8 && /\p{L}/u.test(value) && /\d/.test(value) ? '' : 'La contraseña debe tener al menos 8 caracteres, con letras y números.';
    if (name === 'confirmacion') return value === (el.form?.elements.namedItem('contrasena')?.value || '') ? '' : 'Las contraseñas no coinciden.';
    if (name === 'dni_representante') return new RegExp(P.DNI).test(value) ? '' : 'El DNI debe tener exactamente 8 números.';
    if (name === 'ruc') return new RegExp(P.RUC).test(value) ? '' : 'El RUC debe tener exactamente 11 números.';
    if (name === 'tiempo_llegada_min') return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 600 ? '' : 'Escribe los minutos que tardarán, de 1 a 600 (Ej. 40).';
    if (name === 'numero_beneficiarios') return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 100000 ? '' : 'Escribe cuántas personas se benefician, solo números (Ej. 60).';
    if (name === 'cantidad') return /^\d{1,6}([.,]\d{1,2})?$/.test(value) && Number(value.replace(',', '.')) > 0 && Number(value.replace(',', '.')) <= 100000 ? '' : 'Escribe solo números, mayor que 0 y hasta 100 000 (Ej. 30 o 2.5).';
    if (WORDS.includes(name)) {
      if (/[<>{}[\]\\|^~`]/.test(value)) return 'No uses los signos < > { } [ ] \\ | ^ ~ `.';
      if (letters(value) < 2) return 'Escribe con palabras, no solo números o símbolos.';
    }
    return '';
  }
  // Muestra el mensaje debajo del campo, sin esperar a que se envíe el formulario.
  function check(el) {
    if (!el.name || !el.setCustomValidity || el.type === 'hidden' || el.disabled) return true;
    const message = problem(el);
    el.setCustomValidity(message);
    const label = el.closest('label');
    let note = label?.querySelector('.field-error');
    if (message && label && !note) { note = document.createElement('small'); note.className = 'field-error'; label.append(note); }
    if (note) { note.textContent = message; note.hidden = !message; }
    el.classList.toggle('is-invalid', Boolean(message));
    return !message;
  }

  // Filtrado mientras se escribe: no deja poner letras donde van números ni números en los nombres.
  document.addEventListener('input', event => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement)) return;
    const before = el.value;
    if (el.name === 'telefono') el.value = before.replace(/\D/g, '').slice(0, 9);
    else if (el.name === 'cantidad') el.value = before.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    else if (PERSON.includes(el.name)) el.value = before.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ'.\- ]/g, '');
    else if (el.name === 'correo') el.value = before.replace(/\s/g, '').toLowerCase();
    else if (el.name === 'dni_representante') el.value = before.replace(/\D/g, '').slice(0, 8);
    else if (el.name === 'ruc') el.value = before.replace(/\D/g, '').slice(0, 11);
    else if (el.name === 'numero_beneficiarios') el.value = before.replace(/\D/g, '').slice(0, 6);
    else if (el.name === 'tiempo_llegada_min') el.value = before.replace(/\D/g, '').slice(0, 3);
    if (el.validationMessage || el.value !== before) check(el);
    // Si cambia la contraseña, la confirmación ya escrita se vuelve a comparar.
    const confirmation = el.name === 'contrasena' && el.form?.elements.namedItem('confirmacion');
    if (confirmation?.value) check(confirmation);
  }, true);
  // Al salir del campo se muestra el problema; al enviar se revisan todos antes de que el formulario siga.
  document.addEventListener('focusout', event => { if (event.target.name) check(event.target); });
  document.addEventListener('submit', event => { for (const el of event.target.elements || []) check(el); }, true);
  // Las teclas e, E y + son válidas en los campos numéricos del navegador, pero no en una temperatura.
  document.addEventListener('keydown', event => { if (event.target.name === 'temperatura_c' && ['e', 'E', '+'].includes(event.key)) event.preventDefault(); });

  // Provincias y distritos del departamento de Puno.
  const options = (list, current, placeholder) => `<option value="">${placeholder}</option>${list.map(v => `<option ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
  const provinceOptions = current => options(Object.keys(P.PROVINCIAS), current, 'Elige la provincia');
  const districtOptions = (provincia, current) => options(P.PROVINCIAS[provincia] || [], current, provincia ? 'Elige el distrito' : 'Primero elige la provincia');
  // Para donaciones: todos los distritos, agrupados por provincia.
  const allDistrictOptions = current => `<option value="">Elige el distrito</option>${Object.entries(P.PROVINCIAS).map(([prov, list]) => `<optgroup label="${esc(prov)}">${list.map(v => `<option ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('')}</optgroup>`).join('')}`;
  document.addEventListener('change', event => {
    if (event.target.name !== 'provincia' || event.target.tagName !== 'SELECT') return;
    const district = event.target.form?.elements.namedItem('distrito');
    if (district) district.innerHTML = districtOptions(event.target.value, '');
  });

  function updateDonorFields(form, requirePhoto) {
    const type = form.elements.namedItem('tipo_establecimiento');
    const particular = type && !type.disabled && type.value === 'particular';
    const ruc = form.querySelector('[data-business-ruc]');
    if (ruc) {
      ruc.hidden = type.disabled || particular;
      const input = ruc.querySelector('input');
      input.disabled = ruc.hidden;
      input.required = !ruc.hidden;
    }
    const name = form.querySelector('[data-entity-label]');
    if (name && type && !type.disabled) {
      name.textContent = particular ? 'Nombre con el que donas' : 'Nombre de tu negocio';
      form.elements.namedItem('entidad').placeholder = particular ? 'Ej. María Quispe' : 'Ej. Panadería San Juan';
    }
    const photo = form.elements.namedItem('foto_local');
    if (photo) photo.required = requirePhoto && !particular;
    const label = form.querySelector('[data-profile-photo-label]');
    if (label) label.textContent = particular || !requirePhoto ? 'Foto de perfil (opcional)' : 'Foto de la fachada o del logo';
  }

  // Botón de ojo junto a cada campo de contraseña para mostrarla u ocultarla.
  let passwordSequence = 0;
  function revealPasswords(root = document) {
    root.querySelectorAll?.('input[type="password"]:not([data-reveal])').forEach(input => {
      input.dataset.reveal = 'true';
      // El inicio de sesión ya trae su propio botón.
      if (input.closest('.password-field')) return;
      const wrap = document.createElement('span'); wrap.className = 'password-field';
      input.before(wrap); wrap.append(input);
      const toggle = document.createElement('button');
      toggle.type = 'button'; toggle.className = 'password-toggle';
      if (!input.id) input.id = `rea-rule-password-${++passwordSequence}`;
      toggle.dataset.togglePassword = input.id;
      toggle.setAttribute('aria-label', 'Mostrar contraseña'); toggle.setAttribute('aria-pressed', 'false');
      toggle.innerHTML = '<i class="fa-regular fa-eye" aria-hidden="true"></i>';
      wrap.append(toggle);
    });
  }
  const start = () => { revealPasswords(); new MutationObserver(() => revealPasswords()).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.REARules = { check, problem, provinceOptions, districtOptions, allDistrictOptions, revealPasswords, updateDonorFields };
})();
