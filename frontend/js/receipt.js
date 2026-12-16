/* Resumen visual antes de confirmar y comprobante PDF del registro de una donación o de una solicitud. */
(() => {
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  // Textos que ve el usuario para los valores guardados (los mismos del formulario).
  const names={
    categoria:{'Panadería':'Pan y panadería','Lácteos':'Leche, queso y yogur','Alimentos preparados':'Comida preparada','Abarrotes':'Abarrotes'},
    unidad:{unidades:'Unidades',kg:'Kilos (kg)',litros:'Litros',porciones:'Porciones / platos',cajas:'Cajas',bolsas:'Bolsas'},
    conservacion:{'Temperatura ambiente':'Fuera de la refrigeradora','Refrigerado':'En la refrigeradora','Congelado':'Congelado','Mantener caliente':'Debe mantenerse caliente','Otra condición declarada':'Otro'}
  };
  const show=(group,value)=>names[group][value]||value||'';
  const when=value=>value?new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)).replace(/[  ]/g,' '):'';
  const qty=value=>new Intl.NumberFormat('es-PE',{maximumFractionDigits:2}).format(Number(value||0));
  const states={disponible:'Publicada',pendiente:'Enviada, espera respuesta',aceptada:'Aceptada',rechazada:'Rechazada',cancelada:'Cancelada',en_proceso:'En proceso',finalizada:'Entregada',expirada:'Vencida',en_revision:'En revisión'};
  const ANGLES=['De frente','De costado','De cerca','Del empaque','Detalle adicional'];
  const card=(icon,label,main,extra)=>`<div class="rp-card"><span class="rp-icon"><i class="${icon}"></i></span><div><small>${label}</small><strong>${esc(main)}</strong>${extra?`<span>${esc(extra)}</span>`:''}</div></div>`;
  const buttons=(back,confirm,text,draft)=>`<div class="mvp-message error" data-form-error tabindex="-1" hidden></div><div class="dialog-actions"><button class="btn btn-secondary" type="button" data-action="${back}"><i class="fa-solid fa-pen"></i> Corregir</button><button class="btn btn-secondary" type="button" data-action="${draft}"><i class="fa-solid fa-file-pdf"></i> Descargar borrador</button><button class="btn btn-primary" type="button" data-action="${confirm}"><i class="fa-solid fa-check"></i> ${text}</button></div>`;

  // d usa los nombres del formulario/API: alimento, categoria, cantidad, unidad, fechas, direccion_recojo...
  // Todos los datos del formulario, en el mismo orden que el comprobante PDF (los vacíos se muestran como tales).
  function donationRows(d,user={},profile={}){
    return [
      ['Qué vas a donar','fa-solid fa-box-open',[['Alimento',d.alimento],['Tipo de alimento',d.categoria],['Cantidad',`${qty(d.cantidad)} ${show('unidad',d.unidad)}`],['Estado observado',d.estado_alimento_declarado==='sin_novedad'?'Buen estado declarado':d.estado_alimento_declarado==='requiere_revision'?'Con detalles por revisar':'Sin información'],['Detalles',d.descripcion||'Sin detalles']]],
      ['Cómo se guarda','fa-solid fa-snowflake',[['Forma de guardarlo',show('conservacion',d.conservacion_declarada)],['Empaque',d.envase],['Debe ir frío en el viaje',d.requiere_cadena_frio?'Sí':'No'],['Temperatura',d.temperatura_declarada||'No indicada']]],
      ['Horario de recojo','fa-regular fa-clock',[['Se puede recoger desde',when(d.fecha_disponibilidad)],['Se puede recoger hasta',when(d.fecha_limite_recojo)],['Consumir antes de',when(d.fecha_limite_aprovechamiento_declarada)||'No indicado'],['Indicaciones para el recojo',d.observaciones||'Sin indicaciones']]],
      ['Lugar de recojo','fa-solid fa-location-dot',[['Dirección',d.direccion_recojo],['Distrito',d.distrito||'-'],['Referencia',d.referencia||d.indicaciones_recojo||'Sin referencia'],['Ubicación en el mapa',d.latitud_recojo!=null?`Marcada (${Number(d.latitud_recojo).toFixed(5)}, ${Number(d.longitud_recojo).toFixed(5)})`:'Sin marcar']]],
      ['Quién dona','fa-solid fa-store',[['Negocio',profile.nombre_establecimiento||d.donante_nombre||'-'],['RUC',profile.ruc||'-'],['Representante',user.nombre||profile.responsable||'-'],['Celular o teléfono',user.telefono||'-']]]
    ];
  }
  function preview(d,photos,user={},profile={},draftReason=''){
    return `<div class="receipt-preview">
      <p class="section-kicker">${draftReason ? 'BORRADOR PRIVADO' : 'ASÍ VERÁN TU PUBLICACIÓN'}</p>
      <article class="rp-offer-card">${photos[0]?.url?`<img src="${esc(photos[0].url)}" alt="Foto principal del alimento">`:''}<div><span class="rp-chip">${esc(d.categoria)}</span><h3>${esc(d.alimento)}</h3><p>${esc(profile.nombre_establecimiento||'Tu establecimiento')}</p><strong>${qty(d.cantidad)} ${esc(show('unidad',d.unidad))}</strong><p><i class="fa-solid fa-location-dot"></i> ${esc(d.direccion_recojo)} · ${esc(d.distrito)}</p><p><i class="fa-regular fa-clock"></i> Recojo hasta ${esc(when(d.fecha_limite_recojo))}</p></div></article>
      <div class="rp-hero"><div class="rp-qty"><strong>${qty(d.cantidad)}</strong><span>${esc(show('unidad',d.unidad))}</span></div><div><small>VAS A DONAR</small><h3>${esc(d.alimento)}</h3><span class="rp-chip">${esc(d.categoria)}</span></div></div>
      <div class="rp-photos">${photos.filter(p=>p.url).map(p=>`<figure><img src="${esc(p.url)}" alt="Foto ${esc(p.title.toLowerCase())}"><figcaption>${esc(p.title)}</figcaption></figure>`).join('')}</div>
      <div class="rp-sections">${donationRows(d,user,profile).map(([title,icon,rows])=>`<section class="rp-section"><h4><i class="${icon}"></i> ${esc(title)}</h4><dl>${rows.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>`).join('')}</div>
      <p class="rp-note"><i class="fa-solid fa-file-pdf"></i> Al confirmar, tu donación quedará registrada y se descargará un <strong>comprobante en PDF</strong> con estos mismos datos.</p>
      ${draftReason ? `<p class="mvp-message warning">${esc(draftReason)} El borrador quedará en Mis donaciones.</p>` : ''}
      ${buttons('close-dialog','confirm-publish',draftReason ? 'Guardar borrador' : 'Confirmar y publicar','draft-donation')}
    </div>`;
  }

  // r: valores del formulario de solicitud; d: donación que se pide.
  function requestPreview(r,d,profile={}){
    const photo=d.fotos?.[0]?.url;
    return `<div class="receipt-preview">
      <div class="rp-hero"><div class="rp-qty"><strong>${qty(d.cantidad)}</strong><span>${esc(show('unidad',d.unidad))}</span></div><div><small>VAS A SOLICITAR</small><h3>${esc(d.alimento)}</h3><span class="rp-chip">Dona: ${esc(d.donante?.nombre_establecimiento||d.donante_nombre||'Donante')}</span></div>${photo?`<img class="rp-thumb" src="${esc(photo)}" alt="Foto del alimento">`:''}</div>
      <div class="rp-grid">
        ${card('fa-solid fa-people-roof','BENEFICIARIA',profile.nombre||'Tu entidad',`${profile.direccion||''}${profile.distrito?` · ${profile.distrito}`:''}`)}
        ${card('fa-solid fa-user','QUIÉN RECOGE',r.responsable_recojo,`Teléfono: ${r.telefono}`)}
        ${card('fa-regular fa-clock','CUÁNDO IRÁN',when(r.fecha_propuesta),`${r.tiempo_llegada_min ? 'Llegada estimada: ' + r.tiempo_llegada_min + ' min · ' : ''}Se puede recoger hasta: ${when(d.fecha_limite_recojo)}`)}
        ${card('fa-solid fa-truck','CÓMO LO LLEVARÁN',r.transporte_declarado,`En: ${r.recipiente_declarado} · Lo mantienen frío: ${r.dispone_cadena_frio?'Sí':'No'}`)}
        ${card('fa-solid fa-location-dot','DÓNDE SE RECOGE',d.direccion_recojo,[d.distrito,d.referencia].filter(Boolean).join(' · '))}
        ${r.observaciones?card('fa-regular fa-comment','MENSAJE PARA EL DONANTE',r.observaciones):''}
      </div>
      ${d.requiere_cadena_frio&&!r.dispone_cadena_frio?'<div class="mvp-message warning">Este alimento debe mantenerse frío y marcaste que no pueden mantenerlo frío. El donante podría rechazar la solicitud.</div>':''}
      <p class="rp-note"><i class="fa-solid fa-file-pdf"></i> Al confirmar, tu solicitud quedará registrada y se descargará un <strong>comprobante en PDF</strong>. La donación no queda reservada hasta que el donante acepte.</p>
      ${buttons('edit-request','confirm-request','Confirmar y enviar','draft-request')}
    </div>`;
  }

  // jsPDF usa fuentes estándar (Latin-1): se reemplazan caracteres que no puede dibujar.
  const clean=value=>String(value??'').replace(/[  ]/g,' ').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/[^\x0a\x20-\x7e\xa0-\xff]/g,'');
  async function jpeg(url){
    if(!url)return null;
    try{
      const blob=await (await fetch(url,{credentials:'same-origin'})).blob();
      const bitmap=await createImageBitmap(blob);
      const size=Math.min(1,900/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*size);canvas.height=Math.round(bitmap.height*size);
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      return {data:canvas.toDataURL('image/jpeg',.82),ratio:canvas.width/canvas.height};
    }catch{return null;}
  }

  // Piezas comunes de los dos comprobantes.
  const W=210,M=15,photoGap=13,green=[11,113,86],soft=[238,244,232],ink=[40,62,52],muted=[110,128,100];
  function newDoc(subtitle,label,number,status,firstPageOffset=0){
    if(!window.jspdf?.jsPDF)throw new Error('No se pudo preparar el comprobante. Recarga la página e inténtalo otra vez.');
    const doc=new window.jspdf.jsPDF({unit:'mm',format:'a4'});
    doc.t=(value,x,y,opt={})=>doc.text(clean(value),x,y,opt);
    doc.nextPage=()=>{doc.addPage();watermark(doc,status);};
    watermark(doc,status,firstPageOffset);
    doc.setFillColor(...green);doc.rect(0,0,W,38,'F');
    doc.setTextColor(255,255,255);doc.setFont('helvetica','bold');doc.setFontSize(22);doc.t('REAlimenta',M,17);
    doc.setFont('helvetica','normal');doc.setFontSize(11);doc.t(subtitle,M,26);
    doc.setFontSize(9);doc.t('Alimentos que crean comunidad · Puno, Perú',M,32);
    doc.setFont('helvetica','bold');doc.setFontSize(10);doc.t(label,W-M,17,{align:'right'});
    doc.setFontSize(24);doc.t(number==null?'BORRADOR':`#${number}`,W-M,29,{align:'right'});
    return doc;
  }
  // Recuadro con fecha de registro, quién registra y estado.
  function registryBox(doc,y,date,whoLabel,who,whoDetail,status){
    const statusCenter=W-M-23;
    doc.setFillColor(...soft);doc.roundedRect(M,y,W-2*M,22,3,3,'F');
    doc.setTextColor(...ink);doc.setFontSize(9);doc.setFont('helvetica','bold');
    doc.t('REGISTRADA EL',M+5,y+7);doc.t(whoLabel,M+62,y+7);doc.t('ESTADO',statusCenter,y+7,{align:'center'});
    doc.setFont('helvetica','normal');doc.setFontSize(10);
    doc.t(when(date||new Date()),M+5,y+14);
    doc.t(doc.splitTextToSize(clean(who),66)[0]||'',M+62,y+14);
    doc.setFontSize(8.5);doc.setTextColor(...muted);doc.t(doc.splitTextToSize(clean(whoDetail),66)[0]||'',M+62,y+19);
    doc.setFontSize(12);doc.setTextColor(...green);doc.setFont('helvetica','bold');
    doc.text(doc.splitTextToSize(clean(status),41),statusCenter,y+14,{align:'center'});
    return y+30;
  }
  function tiles(doc,y,list){
    const tw=(W-2*M-8)/3;
    list.forEach(([value,label],i)=>{
      const x=M+i*(tw+4);
      doc.setDrawColor(200,215,190);doc.setFillColor(255,255,255);doc.roundedRect(x,y,tw,24,3,3,'FD');
      doc.setTextColor(...green);doc.setFont('helvetica','bold');doc.setFontSize(i===0?18:10.5);
      const lines=doc.splitTextToSize(clean(value),tw-8).slice(0,2);doc.text(lines,x+tw/2,lines.length>1&&i>0?y+8:y+11,{align:'center'});
      doc.setTextColor(...muted);doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.t(label,x+tw/2,y+19,{align:'center'});
    });
    return y+32;
  }
  async function photos(doc,y,urls,ph=36){
    doc.setTextColor(...ink);doc.setFont('helvetica','bold');doc.setFontSize(11);doc.t('Fotos del alimento',M,y);y+=4;
    const pw=(W-2*M-8)/3;
    const images=await Promise.all(urls.map(url=>jpeg(url)));
    images.forEach((img,i)=>{
      if(i>0 && i%3===0){y+=ph+photoGap;if(y+ph+photoGap>275){doc.nextPage();y=20;}}
      const x=M+(i%3)*(pw+4);
      doc.setFillColor(245,247,240);doc.rect(x,y,pw,ph,'F');
      if(img){
        // Ajustar dentro del recuadro conservando la proporción.
        let w=pw,h=pw/img.ratio;if(h>ph){h=ph;w=ph*img.ratio;}
        doc.addImage(img.data,'JPEG',x+(pw-w)/2,y+(ph-h)/2,w,h);
      }else{doc.setTextColor(...muted);doc.setFontSize(8);doc.t('Sin foto',x+pw/2,y+ph/2,{align:'center'});}
      doc.setTextColor(...ink);doc.setFont('helvetica','bold');doc.setFontSize(8.5);doc.t(ANGLES[i]||`Foto ${i+1}`,x+pw/2,y+ph+5,{align:'center'});
    });
    return y+ph+photoGap;
  }
  // Secciones en dos columnas, de dos en dos.
  function sections(doc,y,list){
    const cw=(W-2*M-6)/2;
    const draw=([title,rows],x,top)=>{
      let yy=top;
      doc.setFillColor(...green);doc.rect(x,yy,1.4,6,'F');
      doc.setTextColor(...ink);doc.setFont('helvetica','bold');doc.setFontSize(10.5);doc.t(title,x+4,yy+4.5);yy+=10;
      for(const [label,value] of rows){
        doc.setFont('helvetica','normal');doc.setFontSize(7);doc.setTextColor(...muted);doc.t(label.toUpperCase(),x+4,yy);yy+=3.6;
        doc.setFontSize(9.5);doc.setTextColor(...ink);
        const lines=doc.splitTextToSize(clean(value),cw-6).slice(0,8);doc.text(lines,x+4,yy);yy+=lines.length*4+1.9;
      }
      return yy;
    };
    for(let i=0;i<list.length;i+=2){
      const height=section=>section?10+section[1].reduce((total,[,value])=>total+5.5+Math.min(8,doc.splitTextToSize(clean(value),cw-6).length)*4,0):0;
      if(y+Math.max(height(list[i]),height(list[i+1]))>280){doc.nextPage();y=20;}
      y=Math.max(draw(list[i],M,y),list[i+1]?draw(list[i+1],M+cw+6,y):0)+4;
    }
    return y-4;
  }
  function footer(doc,y,code,notes){
    let foot=y+6;
    if(foot>277){doc.nextPage();foot=20;}
    doc.setDrawColor(200,215,190);doc.line(M,foot,W-M,foot);
    doc.setTextColor(...ink);doc.setFont('helvetica','bold');doc.setFontSize(9);
    // El código lo calcula el servidor (tipo, número y fecha del registro): se puede consultar en REAlimenta.
    if(code)doc.t(`Código de verificación: ${code}`,M,foot+6);
    doc.setFont('helvetica','normal');doc.setFontSize(7.5);doc.setTextColor(...muted);
    const all=code?['Para consultarlo, entra a REAlimenta y abre "Consultar código".',...notes]:notes;
    all.forEach((note,i)=>doc.t(note,M,foot+11+i*4));
  }

  function watermark(doc, text, offset=0) {
    const label = clean(text).toUpperCase();
    const width = doc.internal.pageSize.getWidth();
    const centerY = (38 + doc.internal.pageSize.getHeight() - 16) / 2 + offset;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(62);
    const scale = Math.min(1, (width - 2 * M) / doc.getTextWidth(label));
    doc.setFontSize(62 * scale);
    doc.setTextColor(224, 235, 229);
    doc.t(label, width / 2, centerY, { align: 'center', baseline: 'middle' });
  }

  async function download(d,user={},profile={},localPhotos=[],draft=false){
    const status=states[d.estado]||(d.estado?String(d.estado).replace(/_/g,' '):'Publicada');
    const imageUrls=localPhotos.some(p=>p?.url)?localPhotos.filter(p=>p?.url).map(p=>p.url):(d.fotos||[]).map(p=>p.url);
    const photoHeight=36;
    const doc=newDoc(draft?'Vista previa de donación sin publicar':'Comprobante de registro de donación',draft?'VISTA PREVIA':'DONACIÓN N.º',draft?null:d.id_donacion,draft?'Borrador':status,imageUrls.length>3?photoHeight+photoGap:0);
    let y=registryBox(doc,46,d.fecha_creacion,'DONANTE',profile.nombre_establecimiento||d.donante_nombre||'',user.correo||user.nombre||'',draft?'Sin publicar':status);
    y=tiles(doc,y,[[qty(d.cantidad),show('unidad',d.unidad)],[d.alimento,'Qué alimento es'],[d.categoria,'Tipo de alimento']]);
    if(imageUrls.length)y=await photos(doc,y,imageUrls,photoHeight);
    y=sections(doc,y,donationRows(d,user,profile).map(([title,,rows])=>[title,rows]));
    const code=d.codigo_verificacion||'';
    footer(doc,y,draft?'':code,[draft?'Borrador: esta donación aún no ha sido publicada.':`Documento generado el ${when(new Date())} desde REAlimenta. Conserva este archivo como evidencia del registro.`,'La información y las fotos fueron declaradas por el donante. La plataforma no certifica la calidad del alimento.']);
    doc.save(draft?'borrador-donacion.pdf':`comprobante-donacion-${d.id_donacion}.pdf`);
  }

  // r: solicitud tal como la devuelve /api/solicitudes (incluye donacion, organizacion y donante).
  async function downloadRequest(r,user={},profile={},draft=false){
    const d=r.donacion||{},org=r.organizacion||profile||{};
    const delivered = ['confirmado', 'con_problemas'].includes(d.cadena_custodia?.estado) || r.donacion_estado === 'finalizada' && r.estado === 'aceptada';
    const status = delivered ? 'Entregada' : r.estado === 'pendiente' ? 'Pendiente' : states[r.estado] || 'Registrada';
    const photoHeight=30;
    const doc=newDoc(draft?'Vista previa de solicitud sin enviar':'Comprobante de solicitud de donación',draft?'VISTA PREVIA':'SOLICITUD N.º',draft?null:r.id_solicitud,draft?'Borrador':status,d.fotos?.length>3?photoHeight+photoGap:0);
    let y=registryBox(doc,46,r.fecha_creacion||r.fecha_solicitud,'BENEFICIARIA',org.nombre||r.organizacion_nombre||'',user.correo||user.nombre||'',draft?'Sin enviar':status);
    y=tiles(doc,y,[[qty(r.cantidad_solicitada||d.cantidad),show('unidad',d.unidad||r.unidad)],[d.alimento||r.alimento,`Donación #${r.id_donacion}`],[r.donante?.nombre_establecimiento||r.donante_nombre||'-','Quién dona']]);
    if(d.fotos?.length)y=await photos(doc,y,d.fotos.map(f=>f.url),photoHeight);
    y=sections(doc,y,[
      ['Quién recoge',[['Responsable del recojo',r.responsable_recojo],['Teléfono',r.telefono],['Beneficiaria',org.nombre||'-'],['Dirección de la beneficiaria',[org.direccion,org.distrito].filter(Boolean).join(', ')||'-']]],
      ['Cuándo y cómo',[['Fecha y hora propuesta',when(r.fecha_propuesta)],['Tiempo para llegar',r.tiempo_llegada_min?`${r.tiempo_llegada_min} min`:'No indicado'],['Transporte',r.transporte_declarado],['Recipiente',r.recipiente_declarado],['Pueden mantenerlo frío',r.dispone_cadena_frio?'Sí':'No']]],
      ['Lugar de recojo',[['Dirección',d.direccion_recojo||'-'],['Distrito',d.distrito||'-'],['Se puede recoger',`${when(d.fecha_disponibilidad)} a ${when(d.fecha_limite_recojo)}`],['Cómo se guarda',`${show('conservacion',d.conservacion_declarada)}${d.requiere_cadena_frio?' · debe ir frío':''}`]]],
      ['Mensaje para el donante',[['Mensaje',r.observaciones||'-']]]
    ]);
    const code=r.codigo_verificacion||'';
    footer(doc,y,draft?'':code,[draft?'Borrador: esta solicitud todavía no se ha enviado.':`Documento generado el ${when(new Date())} desde REAlimenta. Conserva este archivo como evidencia de tu solicitud.`,'La solicitud no reserva la donación: queda confirmada solo cuando el donante la acepta.']);
    doc.save(draft?'borrador-solicitud.pdf':`comprobante-solicitud-${r.id_solicitud}.pdf`);
  }
  function downloadLookup(record) {
    const status = record.estado_actual === 'pendiente' ? 'Pendiente' : states[record.estado_actual] || record.estado;
    const doc = newDoc('Estado actual del comprobante', record.tipo === 'donacion' ? 'DONACIÓN N.º' : 'SOLICITUD N.º', record.numero, status);
    const dateLabels = ['Publicada', 'Registrada', 'Se puede recoger hasta', 'Hora propuesta'];
    const rows = record.detalles.map(([key, value]) => [key, dateLabels.includes(key) && value ? when(value) : value || '-']);
    const middle = Math.ceil(rows.length / 2);
    const y = sections(doc, 53, [['Datos del registro', rows.slice(0, middle)], ['Estado: ' + record.estado, rows.slice(middle)]]);
    footer(doc, y, record.codigo, ['Documento actualizado el ' + when(new Date()) + '.']);
    doc.save('comprobante-' + record.codigo + '.pdf');
  }

  function downloadEvaluation(account, evaluation, status) {
    const doc = newDoc('Ficha de evaluación de cuenta', 'EVALUACIÓN N.º', evaluation.id_verificacion, status);
    const organization = account.perfil?.nombre_establecimiento || account.perfil?.nombre || account.nombre;
    let y = registryBox(doc, 46, evaluation.fecha, 'CUENTA', organization, '#' + account.id_usuario, status);
    y = sections(doc, y, [
      ['Evaluación', [['Administración', evaluation.administrador], ['Métodos', [...evaluation.tipos, evaluation.tipo_otro].filter(Boolean).join(', ')], ['Código de registro / RUC', evaluation.codigo_registro || evaluation.ruc || '-']]],
      ['Resultado', [['Observaciones', evaluation.observaciones || '-'], ['Motivo', evaluation.motivo || '-'], ['Subsanable', evaluation.subsanable ? 'Sí' : 'No']]],
      ['Documentación', [['Tipos', [...evaluation.documentos_tipos, evaluation.documento_otro].filter(Boolean).join(', ')], ['Archivos', evaluation.documentos.map(file => file.nombre + (evaluation.documentos_reutilizados.includes(file.id_documento) ? ' (reutilizado)' : '')).join('\n') || '-']]]
    ]);
    footer(doc, y, '', ['Ficha de uso interno de administración.']);
    doc.save('ficha-evaluacion-' + evaluation.id_verificacion + '.pdf');
  }

  window.REAReceipt = { preview, download, requestPreview, downloadRequest, downloadLookup, downloadEvaluation };
})();
