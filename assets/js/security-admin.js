// SuperAdmin operations: staff identity proof before enrollment; no secret persistence.
document.addEventListener('DOMContentLoaded',()=>{
  let u;try{u=JSON.parse(sessionStorage.getItem('ubu_user_data')||'null');}catch(_){}
  const add=document.getElementById('addUserBtn');
  if(!add)return;
  if(!u||!u.isSuperAdmin){add.style.display='none';return;}
  function button(label,fn){
    const b=document.createElement('button');b.type='button';b.className='btn btn-secondary';b.style.marginLeft='8px';b.textContent=label;b.addEventListener('click',fn);add.parentElement.appendChild(b);
  }
  button('ออกสิทธิ์สมัครบัญชี',async()=>{
    const a=await Swal.fire({title:'รหัสนักศึกษาที่ตรวจสอบแล้ว',input:'text',inputPlaceholder:'รหัสนักศึกษา',showCancelButton:true});
    if(!a.isConfirmed)return;
    const m=await Swal.fire({title:'อีเมลที่ยืนยันกับเจ้าของบัญชีแล้ว',input:'email',showCancelButton:true});
    if(!m.isConfirmed)return;
    const ok=await Swal.fire({icon:'warning',title:'ยืนยันการตรวจสอบตัวตน',text:'ออกสิทธิ์เฉพาะบุคคลที่ตรวจสอบกับทะเบียนทางการแล้ว ส่งรหัสให้เจ้าของบัญชีผ่านช่องทางส่วนตัวเท่านั้น',showCancelButton:true,confirmButtonText:'ยืนยันและออกรหัส'});
    if(!ok.isConfirmed)return;
    try{
      const res=await callApi('securityIssueEnrollmentInvite',{adminId:u.studentId,token:sessionStorage.getItem('ubu_token'),studentId:String(a.value).trim(),gmail:String(m.value).trim(),identityVerified:true});
      if(!res.success)throw Error(res.message);
      await Swal.fire({title:'รหัสสมัครบัญชี (ใช้ครั้งเดียว 24 ชม.)',text:res.inviteCode,icon:'success',confirmButtonText:'ปิด'});
    }catch(e){Swal.fire({title:'ไม่สามารถออกรหัส',text:e.message,icon:'error'});}
  });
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
