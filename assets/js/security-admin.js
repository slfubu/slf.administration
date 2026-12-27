// SuperAdmin operations: staff identity proof before enrollment; no secret persistence.
document.addEventListener('DOMContentLoaded',()=>{
  let u;try{u=JSON.parse(sessionStorage.getItem('ubu_user_data')||'null');}catch(_){}
  const add=document.getElementById('addUserBtn');
  if(!add)return;
  if(!u||!u.isSuperAdmin){add.style.display='none';return;}
  function button(label,fn){
    const b=document.createElement('button');b.type='button';b.className='btn btn-secondary';b.style.marginLeft='8px';b.textContent=label;b.addEventListener('click',fn);add.parentElement.appendChild(b);
  }
  button('Security Audit Log',async()=>{
    try{
      const r=await callApi('securityGetAuditSummary',{adminId:u.studentId,token:sessionStorage.getItem('ubu_token')});
      if(!r.success)throw Error(r.message);
      const list=(r.data||[]).reverse().map(row=>[row[0],row[2],row[3],row[4],row[5],row[7]].join(' | ')).join('\n');
      const dlg=document.createElement('div');dlg.style.textAlign='left';dlg.style.maxHeight='55vh';dlg.style.overflow='auto';dlg.style.whiteSpace='pre-wrap';dlg.style.fontSize='12px';dlg.textContent=list||'ยังไม่มีข้อมูล';
      await Swal.fire({title:'Security Audit Log (100 รายการล่าสุด)',html:dlg,width:900,confirmButtonText:'ปิด'});
    }catch(e){Swal.fire({title:'ไม่สามารถอ่านบันทึก',text:e.message,icon:'error'});}
  });
});
