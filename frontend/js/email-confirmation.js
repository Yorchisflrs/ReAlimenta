(() => {
  const button = document.querySelector('[data-confirm-email]');
  const message = document.querySelector('[data-email-result]');
  const token = location.hash.slice(1);
  if (!/^[a-f0-9]{64}$/.test(token)) {
    button.hidden = true;
    message.textContent = 'Abre el enlace del correo que recibiste. Puedes pedir otro enlace desde Mi perfil.';
    return;
  }
  history.replaceState(null, '', location.pathname);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const result = await REA.request('/api/auth/correo/confirmar', { method: 'POST', body: { token } });
      message.textContent = result.data.message;
      button.hidden = true;
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
    }
  });
})();
