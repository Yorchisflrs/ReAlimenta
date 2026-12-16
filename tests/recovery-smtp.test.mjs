import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import express from 'express';
import { startSandbox } from './helpers/mysql-sandbox.mjs';
import { setTimeout as wait } from 'node:timers/promises';

let sandbox, db, pool, app, smtp, base, hashPassword;
const deliveries=[];
async function waitFor(check) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await wait(20);
  }
  assert.fail('El servidor de correo de prueba no terminó la operación.');
}
async function call(path, body) {
  const response=await fetch(`${base}/api/auth/recuperacion/${path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,data:await response.json()};
}
before(async () => {
  sandbox=await startSandbox(); process.env.NODE_ENV='test';
  smtp=net.createServer(socket=>{
    let pending='', data=false, lines=[]; socket.write('220 localhost REAlimenta test\r\n');
    socket.on('data',chunk=>{
      pending+=chunk.toString(); let index;
      while((index=pending.indexOf('\r\n'))>=0){
        const line=pending.slice(0,index);pending=pending.slice(index+2);
        if(data){ if(line==='.') { deliveries.push(lines.join('\n'));lines=[];data=false;socket.write('250 Accepted\r\n'); } else lines.push(line); }
        else if(/^EHLO|^HELO/i.test(line))socket.write('250 localhost\r\n');
        else if(/^MAIL FROM|^RCPT TO/i.test(line))socket.write('250 OK\r\n');
        else if(/^DATA/i.test(line)){data=true;socket.write('354 End with dot\r\n');}
        else if(/^QUIT/i.test(line)){socket.write('221 Bye\r\n');socket.end();}
        else socket.write('250 OK\r\n');
      }
    });
  }).listen(0,'127.0.0.1'); await new Promise(r=>smtp.once('listening',r));
  Object.assign(process.env,{SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_SECURE:'false',SMTP_REQUIRE_TLS:'false',SMTP_FROM:'demo@localhost.test',SMTP_USER:'',SMTP_PASSWORD:''});
  ({db,pool}=await import('../backend/src/db.js')); ({hashPassword}=await import('../backend/src/auth.js'));
  const {recoveryRouter}=await import('../backend/src/recovery.js'), {errorHandler}=await import('../backend/src/errors.js');
  const { emailConfirmationRouter } = await import('../backend/src/email-confirmation.js');
  app=express();app.use(express.json());app.use('/api/auth',recoveryRouter,emailConfirmationRouter);app.use(errorHandler);
  app=app.listen(0,'127.0.0.1');await new Promise(r=>app.once('listening',r));base=`http://127.0.0.1:${app.address().port}`;
});
after(async()=>{if(app)await new Promise(r=>app.close(r));if(smtp?.listening)await new Promise(r=>smtp.close(r));await pool?.end();await sandbox?.stop();});

test('Correo real: código solo al destinatario, hash persistido y uso único',async()=>{
  const old=await hashPassword('ClaveAnterior2026!');
  const user=await db.query("INSERT INTO usuarios (nombres, correo, password_hash, telefono, rol, estado) VALUES ('Persona Prueba', 'persona@real.example', ?, '951000000', 'donante', 'activo')",[old]);
  const response=await call('solicitar',{correo:'persona@real.example'});
  assert.equal(response.status,200);assert.equal(response.data.data.demo,undefined);
  await waitFor(() => deliveries.length === 1);
  assert.match(deliveries[0],/persona@real\.example/);
  const code=deliveries[0].replace(/=\n/g,'').match(/\b[a-f0-9]{64}\b/)?.[0];assert.ok(code);
  assert.ok(!JSON.stringify(response.data).includes(code));
  const row=(await db.query('SELECT * FROM recuperacion_contrasenas WHERE id_usuario = ?',[user.insertId])).rows[0];
  assert.equal(row.token_hash.length,64);assert.notEqual(row.token_hash,code);
  const reset=await call('restablecer',{correo:'persona@real.example',codigo:code,contrasena:'ClaveNueva2026!'});
  assert.equal(reset.status,200);assert.equal((await call('restablecer',{correo:'persona@real.example',codigo:code,contrasena:'ClaveNueva2026!'})).status,400);
  assert.equal((await db.query('SELECT * FROM recuperacion_contrasenas WHERE id_usuario = ?',[user.insertId])).rowCount,0);
});

test('Correo real: cuentas suspendidas y administradores no reciben códigos',async()=>{
  const password=await hashPassword('ClaveAnterior2026!');
  await db.query("INSERT INTO usuarios (nombres, correo, password_hash, telefono, rol, estado) VALUES ('Prueba', 'suspendida@real.example', ?, '951000000', 'organizacion', 'suspendido'), ('Prueba', 'admin@real.example', ?, '951000000', 'administrador', 'activo')",[password,password]);
  const before=deliveries.length;
  const missing=await call('solicitar',{correo:'nadie@real.example'});
  assert.deepEqual((await call('solicitar',{correo:'suspendida@real.example'})).data,missing.data);
  assert.deepEqual((await call('solicitar',{correo:'admin@real.example'})).data,missing.data);
  assert.equal(deliveries.length,before);
});

test('Correo real: un envío fallido revoca el código y mantiene la respuesta genérica',async()=>{
  const password=await hashPassword('ClaveAnterior2026!');
  const user=await db.query("INSERT INTO usuarios (nombres, correo, password_hash, telefono, rol, estado) VALUES ('Prueba', 'fallo@real.example', ?, '951000000', 'donante', 'activo')",[password]);
  const previousPort = process.env.SMTP_PORT;
  process.env.SMTP_PORT = '1';
  const result=await call('solicitar',{correo:'fallo@real.example'});
  assert.equal(result.status,200);assert.equal(result.data.data.demo,undefined);
  await waitFor(async () => {
    const result = await db.query("SELECT 1 FROM auditoria WHERE id_usuario = ? AND accion = 'solicitar_recuperacion_correo'", [user.insertId]);
    return result.rowCount && !(await db.query('SELECT 1 FROM recuperacion_contrasenas WHERE id_usuario = ?', [user.insertId])).rowCount;
  });
  process.env.SMTP_PORT = previousPort;
});

test('Confirmación de correo: enlace HTTPS, token persistido como hash y uso único', async () => {
  const { sendEmailConfirmation } = await import('../backend/src/email-confirmation.js');
  const password = await hashPassword('ClaveAnterior2026!');
  const user = await db.query("INSERT INTO usuarios (nombres, correo, password_hash, telefono, rol) VALUES ('Persona Prueba', 'confirmar@real.example', ?, '951000000', 'donante')", [password]);
  assert.equal(await sendEmailConfirmation(user.insertId), 'enviado');
  assert.equal(await sendEmailConfirmation(user.insertId), 'espera');
  const email = deliveries.at(-1).replace(/=\n/g, '');
  assert.match(email, /confirmar@real\.example/);
  const token = email.match(/confirmar-correo\.html#([a-f0-9]{64})/)?.[1];
  assert.ok(token);
  const { rows: [pending] } = await db.query('SELECT token_hash FROM confirmaciones_correo WHERE id_usuario = ?', [user.insertId]);
  assert.notEqual(pending.token_hash, token);
  const confirm = () => fetch(base + '/api/auth/correo/confirmar', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token })
  });
  assert.equal((await confirm()).status, 200);
  assert.equal((await confirm()).status, 400);
  const { rows: [account] } = await db.query('SELECT estado, correo_verificado_en FROM usuarios WHERE id_usuario = ?', [user.insertId]);
  assert.equal(account.estado, 'pendiente');
  assert.ok(account.correo_verificado_en);
});
