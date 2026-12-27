// Security-hardened API client v2.3.1

const API_TIMEOUT_MS = 45000;
const _apiInFlight = new Map();
const _apiMemoryCache = new Map();

function isReadOnlyAction_(actionName) {
    const action = String(actionName || '');
    // การยืนยันตัวตนเพื่อรีเซ็ตรหัสผ่านมีการนับจำนวนครั้งผิดและออก One-Time Token
    if (action === 'verifyUserForReset') return false;
    return /^(get|search|check|verify|adminGet)/i.test(action);
}

function getApiCacheTtl_(actionName) {
    const a = String(actionName || '');

    // Never retain identifiable user records, private images or reports in the API cache.
    if (a !== 'getPublicAnnouncement') return 0;
    if (/Export|CSV|Download/i.test(a)) return 0;

    const exact = {
        // Security-sensitive: ห้าม cache response ที่มี one-time reset token
        verifyUserForReset: 0,

        // Student
        getStudentMenuPermissions: 180000,
        getProfile: 180000,
        getActivities: 90000,
        getStudentActivityHistory: 90000,
        getQueueSlots: 60000,
        getMyQueue: 60000,
        getMyPetitions: 90000,
        checkStudentEligibility2569: 90000,
        checkStudentOverEligibility: 90000,
        checkStudentResignStatus: 90000,
        checkTransferStatus: 90000,

        // Admin
        getSystemMenuSettings: 180000,
        getDashboardStats: 90000,
        getSuspendedUsers: 90000,
        getSuperAdminDetails: 180000,
        getProfileSummaries: 180000,
        getStudentImageReport: 180000,
        getProfileImageHistory: 90000,
        getQueueSlotOptions: 120000,
        getLoanDashboardStats2569: 90000,
        getLoanProfilesSummary2569: 120000,
        getOverLoanDashboardStats: 90000,
        getOverLoanProfilesSummary: 120000,
        getResignDashboardStats: 90000,
        getResignAdminData: 90000,
        getSpecialAccessList: 120000,
        getAdminPetitions: 90000,
        getSpecialLoanAccessList: 120000,
        getAdminAnnList: 180000,
        getTransferRequests: 90000,
        getLoanDashboardStatsWithFaculty2569: 90000,
        getLoanStatistics: 90000,
        getSpecialQueueAccessList: 120000,
        getUsersWithoutProfile: 120000,
        getGysDashboardSummary: 90000,
        getGysAvsDates: 180000
    };
    if (exact[a] != null) return exact[a];

    if (/^search/i.test(a)) return 15000;
    if (/^(check|verify)/i.test(a)) return 15000;
    if (/^get/i.test(a) || /^adminGet/i.test(a)) return 45000;
    return 0;
}

function stablePayloadKey_(actionName, payloadData) {
    const ordered = {};
    Object.keys(payloadData || {}).sort().forEach(k => {
        ordered[k] = payloadData[k];
    });
    return `${actionName}:${JSON.stringify(ordered)}`;
}

function cloneApiValue_(value) {
    if (value == null || typeof value !== 'object') return value;
    try {
        if (typeof structuredClone === 'function') return structuredClone(value);
    } catch (_) {}
    try {
        return JSON.parse(JSON.stringify(value));
    } catch (_) {
        return value;
    }
}

function clearApiCache(actionName) {
    if (!actionName) {
        _apiMemoryCache.clear();
        return;
    }
    const prefix = String(actionName) + ':';
    for (const key of _apiMemoryCache.keys()) {
        if (key.startsWith(prefix)) _apiMemoryCache.delete(key);
    }
}

function getCachedApiValue_(requestKey) {
    const cached = _apiMemoryCache.get(requestKey);
    if (!cached) return undefined;
    if (cached.expiresAt <= Date.now()) {
        _apiMemoryCache.delete(requestKey);
        return undefined;
    }
    return cloneApiValue_(cached.value);
}

function setCachedApiValue_(requestKey, value, ttlMs) {
    if (!ttlMs || ttlMs <= 0) return;
    _apiMemoryCache.set(requestKey, {
        value: cloneApiValue_(value),
        expiresAt: Date.now() + ttlMs
    });
}

async function executeApiRequest_(actionName, payloadData = {}) {
    const safeActionName = String(actionName || '').trim();
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(safeActionName)) {
        throw new Error('คำสั่ง API ไม่ถูกต้อง');
    }
    if (!payloadData || typeof payloadData !== 'object' || Array.isArray(payloadData)) {
        throw new Error('รูปแบบข้อมูล API ไม่ถูกต้อง');
    }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(WEB_APP_URL)) throw Error("ยังไม่ได้กำหนด URL ของระบบหลังบ้านรุ่น V2.3.1");
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
        const nonce = crypto.randomUUID();
        const response = await fetch(WEB_APP_URL, {
            method: 'POST',
            redirect: 'follow',
            cache: 'no-store',
            headers: {
                "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify({
                ...payloadData,
                action: safeActionName, requestNonce: nonce, requestTime: Date.now()
            }),
            signal: controller.signal,
            referrerPolicy: 'no-referrer'
        });

        if (!response.ok) {
            if (response.status === 401 && payloadData.token && payloadData.token===sessionStorage.getItem('ubu_token')) {
                endSlfSession_('SERVER_401', safeActionName);
            }
            throw new Error(`HTTP Error: ${response.status}`);
        }

        const raw = await response.text();
        if (!raw) throw new Error("เซิร์ฟเวอร์ไม่ส่งข้อมูลตอบกลับ");

        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (parseError) {
            console.error("Invalid API response received");
            throw new Error("รูปแบบข้อมูลตอบกลับจากเซิร์ฟเวอร์ไม่ถูกต้อง");
        }

        if (parsed && parsed.fatal === true) {
            if (/^401\b/.test(parsed.message || '') && payloadData.token && payloadData.token === sessionStorage.getItem('ubu_token')) endSlfSession_('SERVER_401', safeActionName, parsed.requestId);
            throw new Error(parsed.message || "ระบบหลังบ้านประมวลผลไม่สำเร็จ");
        }

        return parsed;
    } catch (error) {
        if (error && error.name === 'AbortError') {
            throw new Error("การเชื่อมต่อใช้เวลานานเกินกำหนด กรุณาลองทำรายการใหม่");
        }
        console.error("API Error:", actionName, error);
        if (error instanceof Error && error.message && !error.message.startsWith("HTTP Error")) {
            throw error;
        }
        throw new Error("ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
        clearTimeout(timeoutId);
    }
}

async function callApi(actionName, payloadData = {}, options = {}) {
    if (payloadData.token) {
        if (payloadData.token!==sessionStorage.getItem('ubu_token')) throw new Error('เซสชันนี้ไม่ตรงกับบัญชีที่ใช้งาน');
        const reason=sessionInvalidReason_();
        if (reason) {
            endSlfSession_(reason);
            throw new Error('เซสชันหมดอายุหรือไม่ถูกต้อง');
        }
    }
    const readOnly = isReadOnlyAction_(actionName);
    const forceRefresh = options && options.forceRefresh === true;
    const requestKey = readOnly ? stablePayloadKey_(actionName, payloadData) : null;

    if (readOnly) {
        const ttlMs = getApiCacheTtl_(actionName);

        if (!forceRefresh && ttlMs > 0) {
            const cached = getCachedApiValue_(requestKey);
            if (cached !== undefined) return cached;
        }

        if (_apiInFlight.has(requestKey)) {
            return _apiInFlight.get(requestKey);
        }

        const requestPromise = executeApiRequest_(actionName, payloadData)
            .then(result => {
                if (ttlMs > 0) setCachedApiValue_(requestKey, result, ttlMs);
                return cloneApiValue_(result);
            })
            .finally(() => _apiInFlight.delete(requestKey));

        _apiInFlight.set(requestKey, requestPromise);
        return requestPromise;
    }

    const result = await executeApiRequest_(actionName, payloadData);

    if (!result || result.success !== false) {
        clearApiCache();
    }
    return result;
}

function apiPrefetch(actionName, payloadData = {}) {
    if (!isReadOnlyAction_(actionName) || getApiCacheTtl_(actionName)<=0) return Promise.resolve(null);
    return callApi(actionName, payloadData)
        .catch(error => {
            console.warn("API prefetch skipped:", actionName, error && error.message ? error.message : error);
            return undefined;
        });
}

function apiRefresh(actionName, payloadData = {}) {
    return callApi(actionName, payloadData, { forceRefresh: true });
}

const _apiPreloadStatus = {
    running: false, total: 0, completed: 0, failed: 0, startedAt: 0, finishedAt: 0
};

function normalizePreloadTasks_(tasks) {
    const seen = new Set();
    const normalized = [];
    (Array.isArray(tasks) ? tasks : []).forEach(task => {
        if (!task || !task.action) return;
        const action = String(task.action);
        const payload = task.payload || {};
        // Do not launch private, non-cacheable API reads just after sign-in. Load them on demand.
        if (!isReadOnlyAction_(action) || getApiCacheTtl_(action)<=0) return;
        const key = stablePayloadKey_(action, payload);
        if (seen.has(key)) return;
        seen.add(key);
        normalized.push({ action, payload });
    });
    return normalized;
}

async function apiPreloadQueue(tasks, options = {}) {
    let user;try{user=JSON.parse(sessionStorage.getItem('ubu_user_data')||'null');}catch(_){}
    if(user&&user.role==='admin'&&!user.isSuperAdmin)return {total:0,completed:0,failed:0};
    const queue = normalizePreloadTasks_(tasks);
    if (!queue.length) return { total: 0, completed: 0, failed: 0 };

    const concurrency = Math.max(1, Math.min(Number(options.concurrency) || 2, 3));
    const gapMs = Math.max(0, Number(options.gapMs) || 80);

    Object.assign(_apiPreloadStatus, {
        running: true, total: queue.length, completed: 0, failed: 0,
        startedAt: Date.now(), finishedAt: 0
    });

    let cursor = 0;
    async function worker() {
        while (cursor < queue.length) {
            const task = queue[cursor++];
            const result = await apiPrefetch(task.action, task.payload);
            if (result === undefined) _apiPreloadStatus.failed++;
            else _apiPreloadStatus.completed++;
            if (gapMs > 0 && cursor < queue.length) {
                await new Promise(resolve => setTimeout(resolve, gapMs));
            }
        }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
    _apiPreloadStatus.running = false;
    _apiPreloadStatus.finishedAt = Date.now();
    return { ..._apiPreloadStatus };
}

function scheduleApiPreload(tasks, options = {}) {
    const startDelayMs = Math.max(0, Number(options.startDelayMs) || 250);
    const run = () => apiPreloadQueue(tasks, options).catch(err => {
        console.warn('Background preload stopped:', err);
    });

    setTimeout(() => {
        if ('requestIdleCallback' in window) {
            window.requestIdleCallback(run, { timeout: 1200 });
        } else {
            run();
        }
    }, startDelayMs);
}

function getApiPreloadStatus() {
    return { ..._apiPreloadStatus };
}

function isApiCached(actionName, payloadData = {}) {
    return getCachedApiValue_(stablePayloadKey_(actionName, payloadData)) !== undefined;
}


// Revoke the server-side session before clearing the browser session.
async function revokeCurrentSession() {
    const studentId = sessionStorage.getItem('ubu_student_id');
    const token = sessionStorage.getItem('ubu_token');
    if (!studentId || !token) return { success: false, skipped: true };

    try {
        return await callApi('logout', { studentId, token });
    } catch (error) {
        console.warn('Server-side logout could not be confirmed:', error && error.message ? error.message : error);
        return { success: false, message: error && error.message ? error.message : 'logout failed' };
    }
}

const SLF_SESSION_REASON_KEY='slf_session_end_reason';
const SLF_IDLE_MS=40*60*1000;
let slfSessionClosing_=false;
function clearSlfSession_() {
    clearApiCache();
    _apiInFlight.clear();
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('ubu_')) sessionStorage.removeItem(k);
}
function endSlfSession_(reason='SESSION_INVALID', action='', requestId='') {
    if(slfSessionClosing_)return;
    slfSessionClosing_=true;
    const safeReason=/^(SESSION_INVALID|SESSION_MISSING|SESSION_METADATA|IDLE_TIMEOUT|ABSOLUTE_TIMEOUT|SERVER_401|WRONG_ROLE)$/.test(reason)?reason:'SESSION_INVALID';
    const safeAction=/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(action)?action:'';
    const safeId=/^[a-f0-9-]{36}$/i.test(String(requestId||''))?String(requestId).slice(0,8):'';
    clearSlfSession_();
    sessionStorage.setItem(SLF_SESSION_REASON_KEY,JSON.stringify({reason:safeReason,action:safeAction,requestId:safeId}));
    const app=document.getElementById('appLayout');
    if(app)app.style.display='none';
    window.location.replace('index.html');
}
function sessionInvalidReason_() {
    const token=sessionStorage.getItem('ubu_token'),sid=sessionStorage.getItem('ubu_student_id');
    if(!token||!sid)return 'SESSION_MISSING';
    const role=sessionStorage.getItem('ubu_role'),expires=Date.parse(sessionStorage.getItem('ubu_expires_at')||'');
    const last=Number(sessionStorage.getItem('ubu_last_activity')||0),now=Date.now();
    if(!/^TK-[a-f0-9]{32}$/i.test(token)||!['admin','user'].includes(role)||!Number.isFinite(expires)||!Number.isFinite(last)||last<=0||last>now+60000)return 'SESSION_METADATA';
    if(now>=expires)return 'ABSOLUTE_TIMEOUT';
    if(now-last>=SLF_IDLE_MS)return 'IDLE_TIMEOUT';
    return '';
}
function sessionExpired_() {return !!sessionInvalidReason_();}
function saveLoginSession_(user,submittedId) {
    const sid=String(user&&user.studentId||'').trim(),role=String(user&&user.role||'').trim().toLowerCase();
    const token=user&&user.token,expires=Date.parse(user&&user.expiresAt);
    if(!sid||sid!==String(submittedId).trim()||!['admin','user'].includes(role)||
       typeof token!=='string'||!/^TK-[a-f0-9]{32}$/i.test(token)||!Number.isFinite(expires)||expires<=Date.now()) {
        clearSlfSession_();
        throw Error('ข้อมูลเซสชันหลังเข้าสู่ระบบไม่สมบูรณ์ (LOGIN-SESSION) กรุณาตรวจสอบว่า Backend และ GitHub Pages เป็นรุ่นเดียวกัน');
    }
    const {token:omitToken,...profile}=user;
    profile.studentId=sid;profile.role=role;profile.expiresAt=new Date(expires).toISOString();
    clearSlfSession_();
    sessionStorage.removeItem(SLF_SESSION_REASON_KEY);
    sessionStorage.setItem('ubu_student_id',sid);
    sessionStorage.setItem('ubu_token',token);
    sessionStorage.setItem('ubu_role',role);
    sessionStorage.setItem('ubu_expires_at',profile.expiresAt);
    sessionStorage.setItem('ubu_last_activity',String(Date.now()));
    sessionStorage.setItem('ubu_user_data',JSON.stringify(profile));
    return role;
}
function validSlfPageRole_(profile,role) {
    return !sessionInvalidReason_() && !!profile && String(profile.role||'').trim().toLowerCase()===role &&
       sessionStorage.getItem('ubu_role')===role && String(profile.studentId||'').trim()===sessionStorage.getItem('ubu_student_id');
}
if (/View_(Admin|User)\.html$/i.test(location.pathname)) {
    let lastHeartbeat=0, pending=false, closing=false;
    const checkSession=()=>{
      if(closing)return;
      const reason=sessionInvalidReason_();
      if(reason){closing=true;endSlfSession_(reason);}

    };
    const activity=async event=>{
      if(!event.isTrusted||closing||document.hidden)return;
      if(sessionExpired_()){checkSession();return;}
      const now=Date.now();
      if(now-Number(sessionStorage.getItem('ubu_last_activity')||0)>1000)sessionStorage.setItem('ubu_last_activity',String(now));
      if(pending||now-lastHeartbeat<90000)return;
      const token=sessionStorage.getItem('ubu_token'),sid=sessionStorage.getItem('ubu_student_id');if(!token||!sid)return;
      pending=true;lastHeartbeat=now;
      try{await executeApiRequest_('sessionHeartbeat',{studentId:sid,token});}catch(_){}finally{pending=false;}
    };
    for(const e of ['pointerdown','pointermove','keydown','touchstart','scroll'])document.addEventListener(e,activity,{passive:true});
    window.addEventListener('pageshow',checkSession);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkSession()});
    setInterval(checkSession,15000);checkSession();
}
async function getPrivateImageData_(studentId,imageId,adminId){
    const token=sessionStorage.getItem('ubu_token');
    const res=await callApi('getPrivateProfileImage',{studentId, imageId:imageId||'', ...(adminId?{adminId}:{}),token},{forceRefresh:true});
    if(!res||!res.success||!['image/jpeg','image/png','image/webp'].includes(res.mimeType)||typeof res.base64!=='string'||!/^[A-Za-z0-9+/=]+$/.test(res.base64)||res.base64.length>2800000)throw Error('ไม่สามารถแสดงรูปภาพได้');
    return 'data:'+res.mimeType+';base64,'+res.base64;
}
// Private image loader uses authorized API, not Google Drive thumbnail links.
let privateImageQueue_=[],privateImageLoading_=0;
function schedulePrivateImages_(){
    document.querySelectorAll('img[data-private-student]:not([data-private-queued])').forEach(el=>{
      el.dataset.privateQueued='1';privateImageQueue_.push(el);
    }); drainPrivateImages_();
}
function drainPrivateImages_(){
    while(privateImageLoading_<2&&privateImageQueue_.length){
      const el=privateImageQueue_.shift();if(!el.isConnected)continue;
      privateImageLoading_++;
      getPrivateImageData_(el.dataset.privateStudent,el.dataset.privateImage,el.dataset.privateAdmin).then(src=>{if(el.isConnected)el.src=src;}).catch(()=>{if(el.isConnected){el.alt='ไม่สามารถแสดงรูป';el.style.opacity='0.35';}}).finally(()=>{privateImageLoading_--;drainPrivateImages_();});
    }
}
