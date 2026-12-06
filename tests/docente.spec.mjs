import { test, expect } from '@playwright/test';
const login = async page => {
  await page.goto('/login.html'); await page.locator('[data-demo-account="donante"]').click();
  await page.locator('#login-form button[type="submit"]').click();
  await expect(page.locator('.mvp-dashboard-grid')).toBeVisible();
};
test('Correcciones públicas: servicios retirados, pie de página y ojitos alineados en móvil', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  for (const file of ['/', '/login.html', '/registro.html', '/ayuda.html', '/contacto.html', '/terminos.html']) {
    await page.goto(file);
    await expect(page.getByRole('navigation', { name: 'Enlaces del pie de página' })).toBeVisible();
    await expect(page.locator('footer').getByRole('link', { name: 'Preguntas frecuentes' })).toBeVisible();
    await expect(page.locator('[data-search-address], [data-action="search-address"], [data-calculate-route]')).toHaveCount(0);
    if (file === '/') await expect(page.locator('body')).not.toContainText('MVP académico');
  }
  for (const file of ['/login.html', '/registro.html']) {
    await page.goto(file);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const buttons = page.locator('[data-toggle-password]');
      await expect(buttons).toHaveCount(file === '/registro.html' ? 2 : 1);
      const layouts = await buttons.evaluateAll(buttons => buttons.map(button => {
        const input = document.getElementById(button.dataset.togglePassword);
        const a = input.getBoundingClientRect(), b = button.getBoundingClientRect();
        return { width: b.width, height: b.height, offset: Math.abs(b.y + b.height / 2 - a.y - a.height / 2) };
      }));
      expect(layouts.every(layout => layout.width >= 44 && layout.height >= 44 && layout.offset <= 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    const input = page.locator('input[name="contrasena"]');
    await buttonsFirst(page).click(); await expect(input).toHaveAttribute('type', 'text');
    await buttonsFirst(page).click(); await expect(input).toHaveAttribute('type', 'password');
  }
  expect(errors).toEqual([]);
});
const buttonsFirst = page => page.locator('[data-toggle-password]').first();

test('Términos: lectura previa, aceptación separada y versión vigente en el registro', async ({ page }) => {
  await page.goto('/registro.html');
  const block = page.locator('[data-terms-block]');
  await expect(block.locator('[name="acepta_terminos"]')).toBeDisabled();
  await block.getByRole('button', { name: 'Leer términos de uso y datos personales' }).click();
  const dialog = page.locator('.terms-dialog'); await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'He leído los términos' })).toBeDisabled();
  await dialog.locator('.terms-reader').evaluate(element => { element.scrollTop = element.scrollHeight; element.dispatchEvent(new Event('scroll')); });
  await dialog.getByRole('button', { name: 'He leído los términos' }).click();
  await expect(block.locator('[name="acepta_terminos"]')).toBeEnabled();
  await expect(block.locator('[name="acepta_terminos"]')).not.toBeChecked();
  await block.locator('[name="acepta_terminos"]').check();
  await expect(block.locator('[name="version_terminos"]')).toHaveValue('2026-12-05');
});

test('Notas opcionales: vacío, texto corto, conflicto concurrente e incidencia válida', async ({ page, browser }) => {
  await login(page);
  const accepted = await page.evaluate(async () => {
    const now = Date.now(), date = hours => new Date(now + hours * 3600000).toISOString();
    const d = (await REA.request('/api/donaciones', { method: 'POST', body: { alimento: 'Pan para probar notas', categoria: 'Panadería y complementos', cantidad: 10, unidad: 'unidades', fecha_disponibilidad: date(-1), fecha_limite_recojo: date(4), direccion_recojo: 'Lugar de prueba en Puno', distrito: 'Puno', latitud_recojo: -15.84, longitud_recojo: -70.02, conservacion_declarada: 'Temperatura ambiente', requiere_cadena_frio: false, envase: 'Caja cerrada', declaracion_buen_estado: true } })).data;
    return { donation: d.id_donacion, proposed: date(1) };
  });
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  let tracking;
  try {
    const auth = await context.request.post('/api/auth/login', { data: { correo: 'organizacion@realimenta.test', contrasena: 'Realimenta2026!' } });
    const token = (await auth.json()).csrfToken;
    const request = await context.request.post(`/api/donaciones/${accepted.donation}/solicitudes`, { headers: { 'x-csrf-token': token }, data: { responsable_recojo: 'Persona de prueba', telefono: '951000000', tiempo_llegada_min: 20, transporte_declarado: 'Auto', recipiente_declarado: 'Caja', dispone_cadena_frio: false, fecha_propuesta: accepted.proposed } });
    const id = (await request.json()).data.id_solicitud;
    tracking = await page.evaluate(async id => (await REA.request(`/api/solicitudes/${id}/aceptar`, { method: 'POST', body: {} })).data.id_seguimiento, id);
  } finally { await context.close(); }
  await page.locator('.sidebar-nav [data-view="seguimiento"]').click();
  await page.locator(`[data-custody-action="select"][data-id="${tracking}"]`).click();
  for (const [index, text] of ['', 'ok'].entries()) {
    await page.getByRole('button', { name: 'Agregar una nota', exact: true }).click();
    const form = page.locator('#custody-event-form');
    await expect(form.locator('[name="observacion"]')).not.toHaveAttribute('required', '');
    await form.locator('[name="observacion"]').fill(text);
    const saved = page.waitForResponse(response => response.url().endsWith(`/api/seguimiento/${tracking}/hitos`) && response.request().method() === 'POST');
    await form.locator('[type="submit"]').click(); expect((await saved).status()).toBe(201);
    await expect(form).not.toBeVisible();
    await expect(page.locator('.history-total')).toHaveText(`${index + 2} registro(s)`);
  }
  await page.getByRole('button', { name: 'Agregar una nota', exact: true }).click();
  const form = page.locator('#custody-event-form');
  await form.locator('[name="observacion"]').fill('La nota escrita se conserva.');
  await page.evaluate(async id => { const t = (await REA.request(`/api/seguimiento/${id}`)).data; await REA.request(`/api/seguimiento/${id}/hitos`, { method: 'POST', body: { tipo: 'observacion', version: t.version, observacion: 'Cambio concurrente de prueba' } }); }, tracking);
  await form.locator('[type="submit"]').click();
  await expect(form.locator('[data-custody-form-error]')).toContainText('tu nota se conserva');
  await expect(form.locator('[name="observacion"]')).toHaveValue('La nota escrita se conserva.');
  const saved = page.waitForResponse(response => response.url().endsWith(`/api/seguimiento/${tracking}/hitos`) && response.status() === 201);
  await form.locator('[type="submit"]').click(); await saved;
  await expect(page.locator('.history-total')).toHaveText('5 registro(s)');
  await page.getByRole('button', { name: 'Reportar incidencia', exact: true }).click();
  const incident = page.locator('#custody-incident-form');
  await incident.locator('[name="titulo"]').fill('Demora coordinada');
  await incident.locator('[name="descripcion"]').fill('Se avisó de una demora en el recojo durante la prueba.');
  const reported = page.waitForResponse(response => response.url().endsWith(`/api/seguimiento/${tracking}/incidencias`) && response.request().method() === 'POST');
  await incident.locator('[type="submit"]').click(); expect((await reported).status()).toBe(201);
});
