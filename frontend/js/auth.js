document.addEventListener('DOMContentLoaded', () => {
  if (document.querySelector('[data-public-stat]')) {
    REA.request('/api/public/stats').then(result => {
      const data = result.data || result;
      document.querySelectorAll('[data-public-stat]').forEach(item => { item.textContent = data[item.dataset.publicStat] ?? '—'; });
    }).catch(() => { document.querySelector('[data-public-seed-note]').textContent = 'Conteos no disponibles. Inicia el servidor para consultar los registros.'; });
  }
  const login = document.querySelector('#login-form');
  const register = document.querySelector('#register-form');
  const message = document.querySelector('[data-auth-message]');
  const showMessage = (text, success = false) => {
    if (!message) return;
    message.hidden = false;
    message.className = `mvp-message ${success ? 'success' : 'error'}`;
    message.textContent = text;
    message.focus();
  };
  const googleMessages = {
    role: 'Elige Donante o Beneficiaria y continúa con Google para crear tu cuenta.',
    consent: 'Elige si participas como donante o beneficiaria y autoriza el uso de tu nombre y correo.',
    unavailable: 'El acceso con Google estará disponible cuando se configure el cliente OAuth en el servidor.',
    existing: 'Ya existe una cuenta con ese correo. Entra con tu contraseña y vincula Google desde Mi perfil.',
    different: 'La cuenta de Google debe tener el mismo correo de tu perfil de REAlimenta.',
    session: 'Tu sesión cambió. Entra de nuevo y vuelve a vincular Google.',
    suspended: 'Esta cuenta está suspendida. Contacta con administración.',
    cancelled: 'Se canceló el acceso con Google. Puedes volver a intentarlo.',
    state: 'La solicitud de Google venció o no coincide. Vuelve a intentarlo.',
    error: 'No se pudo completar el acceso con Google. Revisa la configuración o inténtalo de nuevo.'
  };
  const googleResult = new URLSearchParams(location.search).get('google');
  if (googleMessages[googleResult]) showMessage(googleMessages[googleResult]);
  const googleHost = login || register;
  if (googleHost) {
    const panel = document.createElement('section');
    panel.className = 'google-auth-panel';
    panel.innerHTML = `<p class="google-auth-divider">O entra más rápido</p><h2>Continuar con Google</h2><p>Usaremos el nombre y correo de tu cuenta Google. Para donar o solicitar, después completarás los datos de tu local y esperaremos la verificación.</p><label class="check-row"><input type="checkbox" data-google-consent><span>Autorizo a REAlimenta a usar mi nombre y correo para crear o encontrar mi cuenta y coordinar donaciones.</span></label><div class="google-auth-actions"><button type="button" class="btn btn-secondary" data-google-role="donante" disabled><strong class="google-g" aria-hidden="true">G</strong> Soy donante</button><button type="button" class="btn btn-secondary" data-google-role="organizacion" disabled><strong class="google-g" aria-hidden="true">G</strong> Soy beneficiaria</button></div><p class="small-muted" data-google-status>Consultando disponibilidad de Google…</p>`;
    const registrationRoles = register && document.querySelector('.registration-role-selector');
    if (registrationRoles) {
      registrationRoles.insertAdjacentElement('afterend', panel);
      panel.querySelector('.google-auth-actions').innerHTML = '<button type="button" class="btn btn-secondary" data-google-role="selected" disabled><strong class="google-g" aria-hidden="true">G</strong> Continuar con Google</button>';
    }
    else {
      googleHost.insertAdjacentElement('afterend', panel);
      panel.querySelector('.google-auth-actions').innerHTML = '<button type="button" class="btn btn-secondary" data-google-role="existing" disabled><strong class="google-g" aria-hidden="true">G</strong> Continuar con Google</button>';
    }
    REA.request('/api/auth/google/status').then(result => {
      const enabled = Boolean(result.data?.enabled);
      panel.querySelectorAll('[data-google-role]').forEach(button => { button.disabled = !enabled; });
      panel.querySelector('[data-google-status]').textContent = enabled ? (register ? 'Completa tus datos después de Google. La cuenta queda pendiente de verificación.' : 'Entrarás con el rol asignado a tu cuenta.') : 'El acceso con Google no está disponible en este momento.';
    }).catch(() => { panel.querySelector('[data-google-status]').textContent = 'No se pudo comprobar Google. Revisa la conexión con el servidor.'; });
    panel.querySelectorAll('[data-google-role]').forEach(button => button.addEventListener('click', () => {
      if (!panel.querySelector('[data-google-consent]').checked) { showMessage('Marca la autorización de datos para continuar con Google.'); return; }
      const query = new URLSearchParams({ consent: '1' });
      if (register) query.set('rol', register.querySelector('[name="rol"]').value);
      location.assign(`/api/auth/google/start?${query}`);
    }));
  }
  const demoPanel = document.querySelector('.demo-account-panel');
  if (demoPanel) {
    demoPanel.hidden = true;
    REA.request('/api/auth/options').then(result => { demoPanel.hidden = result.data?.demo_accounts !== true; }).catch(() => {});
  }
  document.querySelectorAll('[data-demo-account]').forEach(button => button.addEventListener('click', () => {
    document.querySelector('#login-email').value = `${button.dataset.demoAccount}@realimenta.test`;
    document.querySelector('#login-password').value = 'Realimenta2026!';
    document.querySelectorAll('[data-demo-account]').forEach(item => item.classList.toggle('selected', item === button));
    document.querySelector('#login-email').focus();
  }));
  document.querySelectorAll('[data-toggle-password]').forEach(button => button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.togglePassword);
    input.type = input.type === 'password' ? 'text' : 'password';
    button.setAttribute('aria-label', input.type === 'password' ? 'Mostrar contraseña' : 'Ocultar contraseña');
  }));
  login?.addEventListener('submit', async event => {
    event.preventDefault();
    if (!login.reportValidity()) return;
    const button = login.querySelector('[type="submit"]');
    button.disabled = true;
    button.textContent = 'Iniciando sesión…';
    message.hidden = true;
    try {
      const result = await REA.request('/api/auth/login', { method: 'POST', body: { correo: login.correo.value.trim(), contrasena: login.contrasena.value } });
      const user = result.user || await REA.me();
      window.location.assign(REA.destination(user.rol));
    } catch (error) { showMessage(error.message); }
    finally { button.disabled = false; button.textContent = 'Entrar a mi cuenta'; }
  });

  if (!register) return;
  register.provincia.innerHTML = REARules.provinceOptions('Puno');
  register.distrito.innerHTML = REARules.districtOptions('Puno', 'Puno');
  register.tipo_organizacion.innerHTML = `<option value="">Elige el tipo</option>${(window.REAPuno?.TIPOS_ORGANIZACION || []).map(tipo => `<option>${tipo}</option>`).join('')}`;
  // Foto de fachada o logo: se revisa antes de enviar y se muestra una vista previa.
  const photoInput = register.foto_local, preview = document.querySelector('[data-local-preview]');
  const photoProblem = file => !file ? '' : !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? 'Elige una foto JPG, PNG o WebP.' : file.size > 5 * 1024 * 1024 ? 'La foto debe pesar como máximo 5 MB.' : '';
  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0], problem = photoProblem(file);
    photoInput.setCustomValidity(problem);
    if (preview.src) URL.revokeObjectURL(preview.src);
    preview.hidden = !file || Boolean(problem);
    if (file && !problem) preview.src = URL.createObjectURL(file);
    else preview.removeAttribute('src');
    if (problem) photoInput.reportValidity();
  });
  const readBase64 = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('No se pudo leer la foto. Elige otra imagen.'));
    reader.readAsDataURL(file);
  });
  let role = new URLSearchParams(location.search).get('tipo') === 'organizacion' ? 'organizacion' : 'donante';
  let confirmed = false;
  let picker = null;
  const roleInput = register.querySelector('[name="rol"]');
  const selectRole = value => {
    role = value;
    roleInput.value = role;
    document.querySelectorAll('[data-register-role]').forEach(button => { button.classList.toggle('selected', button.dataset.registerRole === role); button.setAttribute('aria-pressed', String(button.dataset.registerRole === role)); });
    document.querySelector('[data-entity-label]').textContent = role === 'donante' ? 'Nombre de tu negocio' : 'Nombre de tu entidad beneficiaria';
    register.entidad.placeholder = role === 'donante' ? 'Ej. Panadería San Juan' : 'Ej. Olla Común Virgen de la Candelaria';
    // Los campos del otro rol se ocultan y se desactivan para que no se validen ni se envíen.
    document.querySelectorAll('[data-role-only]').forEach(field => {
      field.hidden = field.dataset.roleOnly !== role;
      field.querySelectorAll('input, select').forEach(input => { input.disabled = field.hidden; });
    });
  };
  document.querySelectorAll('[data-register-role]').forEach(button => button.addEventListener('click', () => selectRole(button.dataset.registerRole)));
  selectRole(role);
  const updateCoordinates = ({ latitud, longitud }) => {
    register.latitud.value = Number(latitud).toFixed(6);
    register.longitud.value = Number(longitud).toFixed(6);
    confirmed = false;
    document.querySelector('[data-location-confirm]').checked = false;
  };
  if (window.REAMaps) picker = REAMaps.mountPicker(document.querySelector('#registration-map'), { onChange: updateCoordinates });
  document.querySelector('[data-location-confirm]').addEventListener('change', event => { confirmed = event.target.checked; });
  document.querySelector('[data-search-address]').addEventListener('click', async event => {
    const button = event.currentTarget;
    const results = document.querySelector('[data-geocode-results]');
    const query = [register.direccion.value, register.distrito.value, register.provincia.value, 'Perú'].filter(Boolean).join(', ');
    if (!register.direccion.value.trim()) { showMessage('Escribe una dirección antes de buscarla.'); return; }
    button.disabled = true;
    results.replaceChildren();
    try {
      const found = await REAMaps.search(query);
      const locations = Array.isArray(found) ? found : found.data || [];
      if (!locations.length) results.textContent = 'No encontramos esa dirección. Toca el mapa cerca de tu local: el punto es solo referencial.';
      locations.slice(0, 5).forEach(item => {
        const choice = document.createElement('button');
        choice.type = 'button';
        choice.className = 'geocode-result';
        choice.textContent = item.display_name || item.nombre || item.label || 'Seleccionar ubicación';
        choice.addEventListener('click', () => {
          const coordinates = { latitud: Number(item.latitud ?? item.lat), longitud: Number(item.longitud ?? item.lon) };
          updateCoordinates(coordinates);
          picker?.setPosition?.(coordinates.latitud, coordinates.longitud);
          picker?.setLatLng?.(coordinates.latitud, coordinates.longitud);
          results.replaceChildren();
        });
        results.append(choice);
      });
    } catch (error) { results.textContent = `${error.message} Puedes tocar el mapa cerca de tu local: el punto es solo referencial.`; }
    finally { button.disabled = false; }
  });
  register.addEventListener('submit', async event => {
    event.preventDefault();
    if (!register.reportValidity()) return;
    if (register.contrasena.value !== register.confirmacion.value) { showMessage('Las contraseñas no coinciden.'); return; }
    if (!confirmed || !register.latitud.value || !register.longitud.value) { showMessage('Marca en el mapa un punto aproximado de tu local y marca la casilla de confirmación.'); return; }
    const button = register.querySelector('[type="submit"]');
    button.disabled = true;
    button.textContent = 'Creando tu cuenta…';
    try {
      const geographic = Object.fromEntries(['direccion', 'departamento', 'provincia', 'distrito', 'referencia'].map(name => [name, register.elements.namedItem(name).value.trim()]));
      const perfil = { ...geographic, latitud: Number(register.latitud.value), longitud: Number(register.longitud.value), ubicacion_confirmada: true, responsable: register.nombre.value.trim(), dni_representante: register.dni_representante.value };
      if (role === 'donante') Object.assign(perfil, { nombre_establecimiento: register.entidad.value.trim(), ruc: register.ruc.value });
      else Object.assign(perfil, { nombre: register.entidad.value.trim(), tipo_organizacion: register.tipo_organizacion.value, numero_beneficiarios: Number(register.numero_beneficiarios.value) });
      const file = photoInput.files[0];
      const foto = { tipo: file.type, datos: await readBase64(file) };
      await REA.request('/api/auth/register', { method: 'POST', body: { nombre: register.nombre.value.trim(), correo: register.correo.value.trim().toLowerCase(), telefono: register.telefono.value.trim(), contrasena: register.contrasena.value, rol: role, perfil, foto, acepta_datos: register.acepta_datos.checked } });
      showMessage(role === 'donante' ? '¡Gracias por sumarte!' : 'Tu cuenta está PENDIENTE DE VERIFICACIÓN. Te contactaremos al celular o correo que registraste para coordinar. ¡Gracias por unirte a REAlimenta!', true);
      register.hidden = true;
      document.querySelector('[data-registration-success]').hidden = false;
    } catch (error) { showMessage(error.message); }
    finally { button.disabled = false; button.textContent = 'Crear mi cuenta'; }
  });
});
