'use strict';

// ── State ──────────────────────────────────────────────────────────────────
let lastReportText = '';
const videos = { angio: [], echo: [] };   // separate video lists

// ── Tab switching ──────────────────────────────────────────────────────────
function switchTab(tab) {
  ['angio','echo'].forEach(t => {
    document.getElementById(`tab_${t}`).classList.toggle('active', t === tab);
    document.getElementById(`panel_${t}`).classList.toggle('hidden', t !== tab);
  });
}

// ── Drag-and-drop setup ────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  setupDrop('angioZone', 'angio');
  setupDrop('echoZone',  'echo');
});

function setupDrop(zoneId, type) {
  const zone = document.getElementById(zoneId);
  if (!zone) return;
  zone.addEventListener('dragover',  e => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('video/'));
    if (files.length) addVideos(type, files);
  });
}

// ── Video management ───────────────────────────────────────────────────────
function handleUpload(type, input) {
  addVideos(type, [...input.files]);
  input.value = '';
}

function addVideos(type, files) {
  files.forEach(f => {
    if (!videos[type].find(v => v.name === f.name && v.size === f.size))
      videos[type].push(f);
  });
  renderVideoList(type);
  updateInputSummary();
}

function removeVideo(type, index) {
  videos[type].splice(index, 1);
  renderVideoList(type);
  updateInputSummary();
}

function renderVideoList(type) {
  const list  = document.getElementById(`${type}VideoList`);
  const badge = document.getElementById(`${type}Badge`);
  const count = videos[type].length;

  badge.textContent = count;
  badge.style.display = count > 0 ? 'inline-flex' : 'none';

  list.innerHTML = videos[type].map((f, i) => `
    <div class="video-item">
      <span class="video-num">${i + 1}</span>
      <div class="video-info">
        <div class="video-fname" title="${f.name}">${f.name}</div>
        <div class="video-fsize">${(f.size / 1024 / 1024).toFixed(1)} MB</div>
      </div>
      <button class="video-remove" onclick="removeVideo('${type}',${i})">✕</button>
    </div>`).join('');
}

function updateInputSummary() {
  const summary = document.getElementById('inputSummary');
  const aCount  = videos.angio.length;
  const eCount  = videos.echo.length;
  const show    = aCount > 0 || eCount > 0;
  summary.style.display = show ? 'block' : 'none';

  document.getElementById('is_angio').innerHTML = aCount > 0
    ? `<span class="is-icon angio-icon">🩺</span> <strong>${aCount}</strong> angiography video${aCount>1?'s':''} loaded`
    : '';
  document.getElementById('is_echo').innerHTML = eCount > 0
    ? `<span class="is-icon echo-icon">🫀</span> <strong>${eCount}</strong> echo video${eCount>1?'s':''} loaded`
    : '';
}

// ── Analysis ───────────────────────────────────────────────────────────────
async function runAnalysis() {
  const echoText  = document.getElementById('echoReport').value.trim();
  const angioText = document.getElementById('angioReport').value.trim();
  const totalVids = videos.angio.length + videos.echo.length;

  if (!echoText && !angioText && totalVids === 0) {
    alert('Please upload at least one video or enter report text in either tab.');
    return;
  }

  setLoading(true);
  animateLoadingBar();

  const fd = new FormData();
  fd.append('patient_name', sessionStorage.getItem('patient_name') || '');
  fd.append('patient_age',  sessionStorage.getItem('patient_age')  || '');
  fd.append('echo_report',  echoText);
  fd.append('angio_report', angioText);
  fd.append('angio_video_count', videos.angio.length);
  fd.append('echo_video_count',  videos.echo.length);
  videos.angio.forEach((f, i) => fd.append(`angio_video_${i}`, f));
  videos.echo.forEach( (f, i) => fd.append(`echo_video_${i}`,  f));

  try {
    const res  = await fetch('/analyze', { method: 'POST', body: fd });
    const data = await res.json();
    if (data.error) { showReportError(data.error); return; }

    if (data.structures && typeof updateHeartColors === 'function')
      updateHeartColors(data.structures);

    renderMedicalReport(data);
    renderDiseaseCards(data.diseases || []);

  } catch (err) {
    showReportError('Connection error. Make sure the Flask server is running.');
  } finally {
    setLoading(false);
  }
}

// ── Medical Report Card ────────────────────────────────────────────────────
function renderMedicalReport(data) {
  const pName = sessionStorage.getItem('patient_name') || 'Patient';
  const pAge  = sessionStorage.getItem('patient_age')  || '—';
  const ev    = data.echo_values    || {};
  const af    = data.angio_findings || { stenosis: [] };
  const dis   = data.diseases       || [];
  const today = new Date().toLocaleDateString('en-IN',
    { day: 'numeric', month: 'short', year: 'numeric' });

  const aVids = videos.angio.length;
  const eVids = videos.echo.length;

  // ── helpers ──────────────────────────────────────────────
  const rv = (v, unit, ok) => {
    if (v == null) return `<span class="rv-na">—</span>`;
    return `<span class="${ok ? 'rv-normal' : 'rv-abnormal'}">${v}${unit}</span>`;
  };

  const disFor = key => dis.find(d => d.structure === key);

  const valveTxt = (key, normal) => {
    const d = disFor(key);
    if (!d) return `<span class="rv-normal">Normal</span>`;
    const cls = d.color === 'red' ? 'rv-critical' : d.color === 'orange' ? 'rv-abnormal' : 'rv-mild';
    const area = key === 'mitral_valve' && ev.MVA ? `, MVA ${ev.MVA} cm²`
               : key === 'aortic_valve' && ev.AVA ? `, AVA ${ev.AVA} cm²` : '';
    return `<span class="${cls}">${d.severity}${area} (Normal: ${normal})</span>`;
  };

  const chamberTxt = key => {
    const d = disFor(key);
    if (!d) return `<span class="rv-normal">Normal</span>`;
    const cls = d.color === 'red' ? 'rv-critical' : d.color === 'orange' ? 'rv-abnormal' : 'rv-mild';
    return `<span class="${cls}">${d.severity} — ${d.measured || ''}</span>`;
  };

  const impression = dis.length > 0
    ? dis.map(d => `• ${d.description}`).join('<br>')
    : '• No significant cardiac pathology detected. Cardiac function within normal limits.';

  // ── video source rows ─────────────────────────────────────
  const videoRows = [
    aVids > 0 ? `<div class="rc-video-row">
      <span class="rc-video-label angio-label">🩺 Angiography (${aVids} video${aVids>1?'s':''}):</span>
      ${videos.angio.map((f,i)=>`<span class="rc-video-chip angio-chip">${i+1}. ${f.name}</span>`).join('')}
    </div>` : '',
    eVids > 0 ? `<div class="rc-video-row">
      <span class="rc-video-label echo-label">🫀 Echocardiography (${eVids} video${eVids>1?'s':''}):</span>
      ${videos.echo.map((f,i)=>`<span class="rc-video-chip echo-chip">${i+1}. ${f.name}</span>`).join('')}
    </div>` : '',
  ].filter(Boolean).join('');

  const html = `
  <div class="rc-card" id="reportCard">

    <!-- Header -->
    <div class="rc-header">
      <div class="rc-hosp-block">
        <div class="rc-hosp-name">❤️ Heart Disease Detection System</div>
        <div class="rc-hosp-sub">AI-Powered Cardiac Analysis · Echocardiography &amp; Angiography</div>
      </div>
      <div class="rc-title-block">
        <div class="rc-main-title">ECHOCARDIOGRAPHY &amp; COLOUR DOPPLER REPORT</div>
      </div>
    </div>

    <!-- Patient bar -->
    <div class="rc-patient-bar">
      <div class="rc-pfield"><span class="rc-plabel">Name:</span> <strong>${pName}</strong></div>
      <div class="rc-pfield"><span class="rc-plabel">Age:</span> <strong>${pAge} Yrs</strong></div>
      <div class="rc-pfield"><span class="rc-plabel">Date:</span> <strong>${today}</strong></div>
      <div class="rc-pfield">
        <span class="rc-plabel">Inputs:</span>
        ${aVids > 0 ? `<span class="rc-input-tag angio-tag">🩺 ${aVids} Angio</span>` : ''}
        ${eVids > 0 ? `<span class="rc-input-tag echo-tag">🫀 ${eVids} Echo</span>` : ''}
        ${aVids === 0 && eVids === 0 ? '<span style="color:#64748b">Text only</span>' : ''}
      </div>
    </div>

    ${videoRows}

    <!-- MEASUREMENTS -->
    <div class="rc-section">
      <div class="rc-section-title">MEASUREMENTS</div>
      <div class="rc-meas-grid">
        <div class="rc-mrow"><span class="rc-mk">LV.VSd:</span> ${rv(ev.IVS,'cm', ev.IVS>=6&&ev.IVS<=11)}</div>
        <div class="rc-mrow"><span class="rc-mk">LVIDd:</span>  ${rv(ev.LVEDD,'mm',ev.LVEDD>=42&&ev.LVEDD<=58)}</div>
        <div class="rc-mrow"><span class="rc-mk">RV Free Wall:</span> <span class="rv-na">—</span></div>
        <div class="rc-mrow"><span class="rc-mk">LV PWd:</span> ${rv(ev.LVPW,'mm',ev.LVPW>=6&&ev.LVPW<=11)}</div>
        <div class="rc-mrow"><span class="rc-mk">LVISd:</span>  ${rv(ev.LVESD,'mm',ev.LVESD>=25&&ev.LVESD<=40)}</div>
        <div class="rc-mrow"><span class="rc-mk">Aorta:</span>  <span class="rv-na">—</span></div>
        <div class="rc-mrow"><span class="rc-mk">LA (AP):</span>${rv(ev.LA,'mm',ev.LA>=25&&ev.LA<=40)}</div>
        <div class="rc-mrow"><span class="rc-mk">EF%:</span>    ${rv(ev.EF,'%',ev.EF>=55)}</div>
        <div class="rc-mrow"><span class="rc-mk">Pulm. Artery:</span> <span class="rv-na">—</span></div>
      </div>
    </div>

    <!-- VALVES -->
    <div class="rc-section">
      <div class="rc-section-title">VALVES</div>
      <div class="rc-table">
        <div class="rc-trow"><span class="rc-tk">Mitral Valve</span><span class="rc-sep">:</span>${valveTxt('mitral_valve','4–6 cm²')}</div>
        <div class="rc-trow"><span class="rc-tk">Aortic Valve</span><span class="rc-sep">:</span>${valveTxt('aortic_valve','2.5–3.5 cm²')}</div>
        <div class="rc-trow"><span class="rc-tk">Pulmonary Valve</span><span class="rc-sep">:</span>${valveTxt('pulmonary_valve','2–3 cm²')}</div>
        <div class="rc-trow"><span class="rc-tk">Tricuspid Valve</span><span class="rc-sep">:</span>${valveTxt('tricuspid_valve','7–9 cm²')}</div>
      </div>
    </div>

    <!-- CHAMBERS -->
    <div class="rc-section">
      <div class="rc-section-title">CHAMBERS</div>
      <div class="rc-table">
        <div class="rc-trow"><span class="rc-tk">Left Ventricle</span><span class="rc-sep">:</span>${chamberTxt('left_ventricle')}</div>
        <div class="rc-trow"><span class="rc-tk">Right Ventricle</span><span class="rc-sep">:</span>${chamberTxt('right_ventricle')}</div>
        <div class="rc-trow"><span class="rc-tk">Left Atrium</span><span class="rc-sep">:</span>${chamberTxt('left_atrium')}</div>
        <div class="rc-trow"><span class="rc-tk">Right Atrium</span><span class="rc-sep">:</span>${chamberTxt('right_atrium')}</div>
      </div>
    </div>

    <!-- SEPTAE -->
    <div class="rc-section">
      <div class="rc-section-title">SEPTAE</div>
      <div class="rc-table">
        <div class="rc-trow">
          <span class="rc-tk">IVS</span><span class="rc-sep">:</span>
          ${ev.IVS
            ? `<span class="${ev.IVS>11?'rv-abnormal':ev.IVS<6?'rv-abnormal':'rv-normal'}">${ev.IVS} mm — ${ev.IVS>11?'Thickened (Normal 6–11mm)':ev.IVS<6?'Thin':'Normal'}</span>`
            : '<span class="rv-na">Not measured</span>'}
        </div>
      </div>
    </div>

    <!-- GREAT ARTERY -->
    <div class="rc-section">
      <div class="rc-section-title">GREAT ARTERY</div>
      <div class="rc-table">
        <div class="rc-trow"><span class="rc-tk">Aorta</span><span class="rc-sep">:</span><span class="rv-normal">Normal</span></div>
        <div class="rc-trow"><span class="rc-tk">Pulmonary Artery</span><span class="rc-sep">:</span><span class="rv-normal">Normal</span></div>
        <div class="rc-trow"><span class="rc-tk">IVC</span><span class="rc-sep">:</span><span class="rv-normal">Normal</span></div>
      </div>
    </div>

    <!-- DOPPLER STUDY -->
    <div class="rc-section">
      <div class="rc-section-title">DOPPLER STUDY</div>
      <div class="rc-table">
        <div class="rc-trow">
          <span class="rc-tk">Mitral Valve</span><span class="rc-sep">:</span>
          <span class="${ev.MV_gradient>5?'rv-abnormal':'rv-normal'}">
            ${[ev.E_wave?`PV-${ev.E_wave}m/s`:'', ev.A_wave?`AV-${ev.A_wave}m/s`:'', ev.MV_gradient?`Mean Gradient ${ev.MV_gradient} mmHg`:''].filter(Boolean).join(', ') || 'Not measured'}
          </span>
        </div>
        <div class="rc-trow">
          <span class="rc-tk">Aortic Valve</span><span class="rc-sep">:</span>
          <span class="${ev.AV_gradient>20?'rv-abnormal':'rv-normal'}">${ev.AV_gradient?`Mean Gradient ${ev.AV_gradient} mmHg`:'Not measured'}</span>
        </div>
        <div class="rc-trow">
          <span class="rc-tk">Tricuspid Valve</span><span class="rc-sep">:</span>
          <span class="${ev.RVSP>30?'rv-abnormal':'rv-normal'}">${ev.RVSP?`RVSP ${ev.RVSP} mmHg`:'Not measured'}</span>
        </div>
        <div class="rc-trow">
          <span class="rc-tk">Pulmonary Valve</span><span class="rc-sep">:</span>
          <span class="rv-na">Not measured</span>
        </div>
      </div>
    </div>

    <!-- CORONARY ANGIOGRAPHY -->
    ${af.stenosis.length > 0 ? `
    <div class="rc-section">
      <div class="rc-section-title">CORONARY ANGIOGRAPHY</div>
      <div class="rc-table">
        ${af.stenosis.map(s => {
          const cls = s.percent>=70?'rv-critical':s.percent>=50?'rv-abnormal':'rv-mild';
          const sev = s.percent>=70?'Severe':s.percent>=50?'Moderate':'Mild';
          return `<div class="rc-trow"><span class="rc-tk">${s.vessel}</span><span class="rc-sep">:</span><span class="${cls}">${s.percent}% stenosis — ${sev}</span></div>`;
        }).join('')}
      </div>
    </div>` : ''}

    <!-- IMPRESSION -->
    <div class="rc-section rc-impression">
      <div class="rc-section-title">IMPRESSION</div>
      <div class="rc-imp-text">${impression}</div>
    </div>

    <!-- Footer -->
    <div class="rc-footer">
      <div class="rc-disclaimer">⚠ AI-generated report for clinical decision support only. Always consult a qualified cardiologist for diagnosis and treatment.</div>
    </div>

  </div>`;

  const out = document.getElementById('reportOutput');
  out.innerHTML = html;
  lastReportText = document.getElementById('reportCard').innerText;
  document.getElementById('copyBtn').style.display  = 'block';
  document.getElementById('printBtn').style.display = 'block';
}

// ── Print ──────────────────────────────────────────────────────────────────
function printReport() {
  const card = document.getElementById('reportCard');
  if (!card) return;
  const w = window.open('', '_blank');
  w.document.write(`<html><head><title>Cardiac Report</title><style>
    body{font-family:'Segoe UI',sans-serif;background:#fff;color:#111;padding:24px;margin:0}
    .rc-card{max-width:720px;margin:auto;border:2px solid #333;padding:20px;border-radius:4px}
    .rc-header{border-bottom:2px solid #333;padding-bottom:10px;margin-bottom:10px}
    .rc-main-title{font-size:1.05rem;font-weight:800;text-align:center;letter-spacing:1px;margin-top:6px}
    .rc-hosp-name{font-size:1rem;font-weight:700;color:#c00}
    .rc-hosp-sub{font-size:0.78rem;color:#555}
    .rc-patient-bar{display:flex;gap:16px;flex-wrap:wrap;border:1px solid #333;padding:8px;margin-bottom:8px}
    .rc-plabel{font-weight:600}
    .rc-input-tag{padding:2px 8px;border-radius:10px;font-size:0.75rem;font-weight:600}
    .angio-tag{background:#fff0e0;color:#c05000;border:1px solid #c05000}
    .echo-tag{background:#e8f0ff;color:#1a4a9a;border:1px solid #1a4a9a}
    .rc-video-row{font-size:0.78rem;margin-bottom:6px;display:flex;flex-wrap:wrap;gap:4px;align-items:center}
    .rc-video-label{font-weight:600;margin-right:4px}
    .rc-video-chip{padding:2px 7px;border-radius:4px;font-size:0.72rem}
    .angio-chip{background:#fff0e0;color:#c05000}
    .echo-chip{background:#e8f0ff;color:#1a4a9a}
    .rc-section{margin-bottom:10px}
    .rc-section-title{font-weight:800;font-size:0.88rem;border-bottom:1px solid #333;margin-bottom:5px;text-transform:uppercase;padding-bottom:2px}
    .rc-meas-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}
    .rc-mrow,.rc-trow{font-size:0.82rem}
    .rc-mk,.rc-tk{font-weight:600}
    .rc-trow{display:flex;gap:8px}
    .rc-tk{min-width:140px}
    .rc-sep{color:#666}
    .rv-normal{color:#1a7a1a}
    .rv-abnormal{color:#c05000;font-weight:600}
    .rv-critical{color:#c00;font-weight:700}
    .rv-mild{color:#8a6000}
    .rv-na{color:#999}
    .rc-imp-text{font-size:0.82rem;line-height:1.7}
    .rc-impression{background:#fffbe6;border:1px solid #e0c040;padding:8px;border-radius:4px}
    .rc-footer{border-top:1px solid #ccc;margin-top:12px;padding-top:6px;font-size:0.7rem;color:#888}
  </style></head><body>${card.outerHTML}</body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 400);
}

// ── Helpers ────────────────────────────────────────────────────────────────
function renderDiseaseCards(diseases) {
  const c = document.getElementById('diseaseCards');
  c.innerHTML = '';
  diseases.forEach(d => {
    const sev = (d.severity||'').toLowerCase();
    const cls = sev.includes('severe')||sev.includes('critical') ? 'severe'
              : sev.includes('moderate') ? 'moderate' : 'mild';
    c.innerHTML += `<div class="dcard ${cls}">
      <div class="dcard-name">${d.condition}</div>
      <div class="dcard-sev">${d.severity}</div>
    </div>`;
  });
}

function showReportError(msg) {
  document.getElementById('reportOutput').innerHTML =
    `<div class="report-placeholder" style="color:#ef4444"><div style="font-size:2rem">⚠️</div><p>${msg}</p></div>`;
}

function copyReport() {
  if (!lastReportText) return;
  navigator.clipboard.writeText(lastReportText).then(() => {
    const b = document.getElementById('copyBtn');
    b.textContent = '✅ Copied!';
    setTimeout(() => b.textContent = '📋 Copy', 2000);
  });
}

function setLoading(on) {
  document.getElementById('loadingBar').classList.toggle('hidden', !on);
  document.getElementById('loadingText').classList.toggle('hidden', !on);
  const btn = document.getElementById('analyzeBtn');
  btn.disabled = on;
  btn.style.opacity = on ? '0.6' : '1';
  if (!on) document.getElementById('loadingFill').style.width = '0%';
}

function animateLoadingBar() {
  const fill = document.getElementById('loadingFill');
  let w = 0;
  const iv = setInterval(() => {
    w = Math.min(w + Math.random() * 9, 90);
    fill.style.width = w + '%';
    if (w >= 90) clearInterval(iv);
  }, 180);
  setTimeout(() => { fill.style.width = '100%'; }, 2800);
}

document.addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'Enter') runAnalysis(); });
