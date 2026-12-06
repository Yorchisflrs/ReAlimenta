/* Ayuda, contacto y lectura de términos compartidos por todas las vistas. */
(() => {
  const termsMarkup = '<div class="terms-block" data-terms-block><button type="button" class="btn btn-secondary" data-read-terms>Leer términos de uso y datos personales</button><a href="/terminos.html" target="_blank" rel="noopener">Consultar en otra pestaña</a><label class="check-row"><input type="checkbox" name="acepta_terminos" required disabled><span>He leído y acepto los términos de uso y el tratamiento de datos descrito.</span></label><input type="hidden" name="version_terminos"><p class="field-hint" data-terms-status>Abre los términos y léelos antes de marcar la aceptación.</p></div>';
  window.REATerms = { markup: termsMarkup };
  let sequence = 0;
  function mount() {
    document.querySelectorAll('[data-terms-block]').forEach(block => {
      if (!block.querySelector('[data-read-terms]')) block.innerHTML = termsMarkup.replace(/^<div[^>]+>|<\/div>$/g, '');
    });
    document.querySelectorAll('input[type="password"]').forEach(input => {
      if (input.closest('.password-field')) return;
      if (!input.id) input.id = `rea-password-${++sequence}`;
      const wrapper = document.createElement('span'); wrapper.className = 'password-field';
      input.before(wrapper); wrapper.append(input);
      const button = document.createElement('button'); button.className = 'password-toggle'; button.type = 'button'; button.dataset.togglePassword = input.id;
      button.setAttribute('aria-label', 'Mostrar contraseña'); button.setAttribute('aria-pressed', 'false');
      button.innerHTML = '<i class="fa-regular fa-eye" aria-hidden="true"></i>'; wrapper.append(button);
    });
  }
  function renderTerms(root, data) {
    root.replaceChildren();
    const version = document.createElement('p'); version.textContent = `Versión ${data.version}`; root.append(version);
    for (const section of data.sections) {
      const heading = document.createElement('h2'); heading.textContent = section.title;
      const paragraph = document.createElement('p'); paragraph.textContent = section.text; root.append(heading, paragraph);
    }
  }
  let terms;
  const loadTerms = async () => {
    if (terms) return terms;
    const response = await fetch('/api/public/terminos', { credentials: 'same-origin' });
    if (!response.ok) throw new Error('No se pudieron cargar los términos. Vuelve a intentarlo.');
    terms = (await response.json()).data; return terms;
  };
  document.addEventListener('click', async event => {
    const toggle = event.target.closest('[data-toggle-password]');
    if (toggle) {
      const input = document.getElementById(toggle.dataset.togglePassword); if (!input) return;
      const visible = input.type === 'password'; input.type = visible ? 'text' : 'password';
      toggle.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.innerHTML = `<i class="fa-regular ${visible ? 'fa-eye-slash' : 'fa-eye'}" aria-hidden="true"></i>`;
    }
    const read = event.target.closest('[data-read-terms]'); if (!read) return;
    const block = read.closest('[data-terms-block]'), status = block.querySelector('[data-terms-status]');
    read.disabled = true;
    try {
      const data = await loadTerms();
      const dialog = document.createElement('dialog'); dialog.className = 'terms-dialog';
      const title = document.createElement('h2'); title.id = `terms-title-${++sequence}`; title.textContent = data.title;
      dialog.setAttribute('aria-labelledby', title.id);
      const content = document.createElement('div'); content.className = 'terms-reader'; content.tabIndex = 0;
      content.setAttribute('aria-label', 'Contenido de los términos'); renderTerms(content, data);
      const hint = document.createElement('p'); hint.className = 'field-hint'; hint.textContent = 'Lee el contenido hasta el final para continuar.';
      const actions = document.createElement('div'); actions.className = 'dialog-actions';
      const close = document.createElement('button'); close.type = 'button'; close.className = 'btn btn-secondary'; close.textContent = 'Cerrar';
      const confirm = document.createElement('button'); confirm.type = 'button'; confirm.className = 'btn btn-primary'; confirm.textContent = 'He leído los términos'; confirm.disabled = true;
      actions.append(close, confirm); dialog.append(title, content, hint, actions); document.body.append(dialog);
      const update = () => { confirm.disabled = content.scrollTop + content.clientHeight < content.scrollHeight - 5; };
      content.addEventListener('scroll', update);
      close.addEventListener('click', () => dialog.close());
      confirm.addEventListener('click', () => {
        block.querySelector('[name="acepta_terminos"]').disabled = false;
        block.querySelector('[name="version_terminos"]').value = data.version;
        status.textContent = `Términos leídos: versión ${data.version}. Puedes marcar la aceptación.`;
        dialog.close(); block.querySelector('[name="acepta_terminos"]').focus();
      });
      dialog.addEventListener('close', () => { dialog.remove(); read.focus(); }, { once: true });
      dialog.showModal(); requestAnimationFrame(update);
    } catch (error) { status.textContent = error.message; }
    finally { read.disabled = false; }
  });
  document.addEventListener('DOMContentLoaded', async () => {
    let footer = document.querySelector('footer');
    if (!footer) { footer = document.createElement('footer'); document.body.append(footer); }
    footer.className = 'site-footer';
    footer.innerHTML = '<div><a class="site-footer-brand" href="/">REAlimenta</a><span>Alimentos que crean comunidad · Puno, Perú</span></div><nav aria-label="Enlaces del pie de página"><a href="/ayuda.html#preguntas-frecuentes">Preguntas frecuentes</a><a href="/contacto.html">Contacto</a><a href="/terminos.html">Términos y datos personales</a></nav>';
    mount();
    new MutationObserver(mount).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });
    const reader = document.querySelector('[data-terms-page]');
    if (reader) { try { renderTerms(reader, await loadTerms()); } catch (error) { reader.textContent = error.message; } }
    const contact = document.querySelector('#contact-form');
    if (contact) {
      try { await REA.me(); contact.hidden = false; document.querySelector('[data-contact-login]').hidden = true; }
      catch { contact.hidden = true; }
      contact.addEventListener('submit', async event => {
        event.preventDefault(); if (!contact.reportValidity()) return;
        const button = contact.querySelector('[type="submit"]'), status = contact.querySelector('[role="status"]'); button.disabled = true;
        try {
          const response = await REA.request('/api/contacto', { method: 'POST', body: { asunto: contact.asunto.value, mensaje: contact.mensaje.value } });
          status.textContent = response.data.message; contact.reset();
        } catch (error) { status.textContent = error.message; }
        finally { button.disabled = false; }
      });
    }
  });
})();
