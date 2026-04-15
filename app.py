from flask import Flask, request, jsonify, render_template
import re, os, pickle
from werkzeug.utils import secure_filename

app = Flask(__name__)
UPLOAD_FOLDER = 'static/uploads'
ALLOWED_VIDEO = {'mp4','avi','mov','mkv','webm'}
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER
app.config['MAX_CONTENT_LENGTH'] = 200 * 1024 * 1024

MODEL_PATH = os.path.join(os.path.dirname(__file__), 'models', 'heart_model.pkl')
with open(MODEL_PATH, 'rb') as f:
    HEART_MODEL = pickle.load(f)

NORMAL_ECHO = {
    'EF':       {'min':55,  'max':70,  'unit':'%',    'label':'Ejection Fraction'},
    'LVEDD':    {'min':42,  'max':58,  'unit':'mm',   'label':'LV End-Diastolic Diameter'},
    'LVESD':    {'min':25,  'max':40,  'unit':'mm',   'label':'LV End-Systolic Diameter'},
    'IVS':      {'min':6,   'max':11,  'unit':'mm',   'label':'Interventricular Septum'},
    'LVPW':     {'min':6,   'max':11,  'unit':'mm',   'label':'LV Posterior Wall'},
    'LA':       {'min':25,  'max':40,  'unit':'mm',   'label':'Left Atrium Diameter'},
    'RVSP':     {'min':15,  'max':35,  'unit':'mmHg', 'label':'RV Systolic Pressure'},
    'E_wave':   {'min':0.6, 'max':1.3, 'unit':'m/s',  'label':'Mitral E Wave'},
    'A_wave':   {'min':0.4, 'max':0.8, 'unit':'m/s',  'label':'Mitral A Wave'},
    'E_A_ratio':{'min':0.8, 'max':2.0, 'unit':'',     'label':'E/A Ratio'},
    'MVA':      {'min':4.0, 'max':6.0, 'unit':'cm2',  'label':'Mitral Valve Area'},
    'AVA':      {'min':2.5, 'max':3.5, 'unit':'cm2',  'label':'Aortic Valve Area'},
    'AV_Vmax':  {'min':0,   'max':2.5, 'unit':'m/s',  'label':'Aortic Peak Velocity'},
    'AV_mean_G':{'min':0,   'max':20,  'unit':'mmHg', 'label':'Aortic Mean Gradient'},
    'MV_mean_G':{'min':0,   'max':5,   'unit':'mmHg', 'label':'Mitral Mean Gradient'},
    'TAPSE':    {'min':17,  'max':99,  'unit':'mm',   'label':'TAPSE'},
    'GLS':      {'min':-20, 'max':-16, 'unit':'%',    'label':'Global Longitudinal Strain'},
}

VESSEL_TERRITORIES = {
    'LAD':['anterior wall','apex','anterior septum'],
    'LCX':['lateral wall','posterior wall','left atrium'],
    'RCA':['inferior wall','posterior septum','right ventricle'],
}


@app.route('/')
def root():
    return render_template('login.html')

@app.route('/dashboard')
def dashboard():
    return render_template('dashboard.html')


def parse_echo(text):
    t = text.lower()
    v = {}
    pats = {
        'EF':       r'(?:ef|ejection fraction|lvef)\s*[:\s=]+(\d+(?:\.\d+)?)\s*%?',
        'LVEDD':    r'(?:lvedd|lvidd)\s*[:\s=]+(\d+(?:\.\d+)?)\s*(?:mm|cm)?',
        'LVESD':    r'(?:lvesd|lvisd)\s*[:\s=]+(\d+(?:\.\d+)?)\s*(?:mm|cm)?',
        'IVS':      r'(?:ivs|ivsd)\s*[:\s=]+(\d+(?:\.\d+)?)\s*(?:mm|cm)?',
        'LVPW':     r'(?:lvpw|lvpwd)\s*[:\s=]+(\d+(?:\.\d+)?)\s*(?:mm|cm)?',
        'LA':       r'(?:la\b|la diameter|la ap)\s*[:\s=]+(\d+(?:\.\d+)?)\s*(?:mm|cm)?',
        'RVSP':     r'(?:rvsp)\s*[:\s=]+(\d+(?:\.\d+)?)\s*mmhg?',
        'E_wave':   r'(?:e wave|mitral e\b)\s*[:\s=]+(\d+(?:\.\d+)?)\s*m/?s?',
        'A_wave':   r'(?:a wave|mitral a\b)\s*[:\s=]+(\d+(?:\.\d+)?)\s*m/?s?',
        'MVA':      r'(?:mva|mitral valve area)\s*[:\s=]+(\d+(?:\.\d+)?)\s*cm',
        'AVA':      r'(?:ava|aortic valve area)\s*[:\s=]+(\d+(?:\.\d+)?)\s*cm',
        'AV_Vmax':  r'(?:av vmax|aortic peak velocity)\s*[:\s=]+(\d+(?:\.\d+)?)\s*m/?s?',
        'AV_mean_G':r'(?:aortic mean gradient|av mean gradient)\s*[:\s=]+(\d+(?:\.\d+)?)\s*mmhg?',
        'MV_mean_G':r'(?:mitral mean gradient|mv mean gradient)\s*[:\s=]+(\d+(?:\.\d+)?)\s*mmhg?',
        'TAPSE':    r'(?:tapse)\s*[:\s=]+(\d+(?:\.\d+)?)\s*(?:mm|cm)?',
        'GLS':      r'(?:gls|global longitudinal strain)\s*[:\s=]+(-?\d+(?:\.\d+)?)\s*%?',
        'TR_Vmax':  r'(?:tr velocity|tr vmax)\s*[:\s=]+(\d+(?:\.\d+)?)\s*m/?s?',
    }
    for key, pat in pats.items():
        m = re.search(pat, t)
        if m:
            val = float(m.group(1))
            if key in ['LVEDD','LVESD','IVS','LVPW','LA','TAPSE'] and val < 10:
                val = round(val * 10, 1)
            v[key] = val
    if 'E_wave' in v and 'A_wave' in v and v['A_wave'] > 0:
        v['E_A_ratio'] = round(v['E_wave'] / v['A_wave'], 2)
    if 'TR_Vmax' in v and 'RVSP' not in v:
        v['RVSP'] = round(4 * v['TR_Vmax'] ** 2 + 5, 0)
    if 'AV_Vmax' in v:
        v['AV_peak_G'] = round(4 * v['AV_Vmax'] ** 2, 0)
    v['mitral_calcified']    = bool(re.search(r'calcif.{0,20}mitral|mitral.{0,20}calcif|mitral stenosis', t))
    v['aortic_calcified']    = bool(re.search(r'calcif.{0,20}aortic|aortic stenosis', t))
    v['mitral_prolapse']     = bool(re.search(r'mitral.{0,15}prolapse|mvp\b|billowing', t))
    v['mitral_flail']        = bool(re.search(r'flail.{0,15}mitral|mitral.{0,15}flail', t))
    v['mitral_rheumatic']    = bool(re.search(r'rheumatic.{0,15}mitral|commissural fusion', t))
    v['functional_MR']       = bool(re.search(r'functional.{0,10}mr|annular dilation', t))
    v['wall_motion_abnormal']= bool(re.search(r'wall motion abnormality|wma|hypokinesis|akinesis|dyskinesis', t))
    v['diastolic_dysfunction']= bool(re.search(r'diastolic dysfunction|impaired relaxation|restrictive|pseudonormal', t))
    v['LA_dilated']          = bool(re.search(r'dilated.{0,10}left atrium|la.{0,10}dilated|la enlarged', t))
    v['pericardial_effusion']= bool(re.search(r'pericardial effusion|pericardial fluid|tamponade', t))
    v['AF']                  = bool(re.search(r'\baf\b|atrial fibrillation', t))
    v['bicuspid_AV']         = bool(re.search(r'bicuspid|bav\b', t))
    return v


def parse_angio(text):
    t = text.lower()
    findings = {'vessels': {}, 'stenosis': [], 'occlusions': []}
    vessel_map = {
        'LAD': ['lad', 'left anterior descending'],
        'LCX': ['lcx', 'circumflex', 'cx'],
        'RCA': ['rca', 'right coronary'],
        'LCA': ['lca', 'left main'],
    }
    for m in re.finditer(r'(\d+)\s*%\s*(?:stenosis|narrowing|blockage|occlusion)', t):
        pct = int(m.group(1))
        ctx = t[max(0, m.start()-80):m.start()]
        vessel = 'Unknown'
        for v, aliases in vessel_map.items():
            if any(a in ctx for a in aliases):
                vessel = v; break
        loc = next((l for l in ['proximal','mid','distal','ostial'] if l in ctx), '')
        findings['stenosis'].append({'vessel': vessel, 'percent': pct, 'location': loc,
                                     'territory': VESSEL_TERRITORIES.get(vessel, [])})
        if pct >= 70:
            findings['occlusions'].append({'vessel': vessel, 'percent': pct})
    for v, aliases in vessel_map.items():
        if any(a in t for a in aliases):
            findings['vessels'][v] = True
    return findings


def evaluate_echo(ev):
    abnormalities = []
    for key, val in ev.items():
        if isinstance(val, bool): continue
        if key in NORMAL_ECHO:
            ref = NORMAL_ECHO[key]
            if val < ref['min']:
                abnormalities.append({'parameter': ref['label'], 'value': f'{val} {ref["unit"]}',
                                      'status': 'LOW', 'normal': f'{ref["min"]}-{ref["max"]} {ref["unit"]}'})
            elif val > ref['max']:
                abnormalities.append({'parameter': ref['label'], 'value': f'{val} {ref["unit"]}',
                                      'status': 'HIGH', 'normal': f'{ref["min"]}-{ref["max"]} {ref["unit"]}'})
    return abnormalities


def get_valve_scale(area, valve='mitral'):
    norms = {'mitral':(4.0,6.0),'aortic':(2.5,3.5),'tricuspid':(7.0,9.0),'pulmonary':(2.0,3.0)}
    lo, hi = norms.get(valve,(4.0,6.0))
    mid = (lo+hi)/2
    scale = round(area/mid, 2)
    if area > hi*1.5: return 'Severely Enlarged/Calcified', scale, 'red'
    elif area > hi:   return 'Enlarged/Thickened', scale, 'orange'
    elif area >= lo:  return 'Normal', scale, 'green'
    elif area >= 1.5: return 'Mildly Stenotic', scale, 'yellow'
    elif area >= 1.0: return 'Moderately Stenotic', scale, 'orange'
    else:             return 'Severely Stenotic', scale, 'red'


def classify_ef(ef):
    m = HEART_MODEL['ef_thresholds']
    if ef >= m['normal']:           return 'Normal', 'green', 'Normal LV systolic function (EF >=55%)'
    elif ef >= m['mildly_reduced']: return 'Mildly Reduced', 'yellow', 'Mildly reduced LV function (EF 50-54%)'
    elif ef >= m['moderately_reduced']: return 'Moderately Reduced', 'orange', 'Moderately reduced LV function (EF 35-49%) - HFmrEF'
    else: return 'Severely Reduced', 'red', 'Severely reduced LV function (EF <35%) - HFrEF'


def classify_as(ava=None, vmax=None, mean_g=None):
    t = HEART_MODEL['as_severity']
    if ava and ava < t['severe_ava']:   return 'Severe AS', 'red', f'AVA {ava} cm2 <1.0 cm2 - AVR/TAVR indicated'
    if vmax and vmax > t['severe_vmax']:return 'Severe AS', 'red', f'Peak velocity {vmax} m/s >4.0 m/s (Bernoulli dP={round(4*vmax**2)} mmHg)'
    if mean_g and mean_g > t['severe_mean_g']: return 'Severe AS', 'red', f'Mean gradient {mean_g} mmHg >40 mmHg'
    if ava and ava < 1.5:  return 'Moderate AS', 'orange', f'AVA {ava} cm2 - moderate stenosis'
    if vmax and vmax > 3.0:return 'Moderate AS', 'orange', f'Peak velocity {vmax} m/s - moderate AS'
    if ava and ava < 2.5:  return 'Mild AS', 'yellow', f'AVA {ava} cm2 - mild stenosis'
    return 'Normal', 'green', 'Aortic valve within normal limits'


def classify_diastolic(ev):
    ea = ev.get('E_A_ratio'); ee = ev.get('E_e_ratio')
    if ea is None and not ev.get('diastolic_dysfunction'): return None
    if ea and ea < 0.8:
        return {'grade':'Grade I - Impaired Relaxation','color':'yellow',
                'description':'E/A <0.8. Impaired LV relaxation. Normal filling pressures.'}
    if ea and ea > 2.0:
        return {'grade':'Grade III - Restrictive','color':'red',
                'description':'E/A >2.0. Restrictive filling. Severely elevated filling pressures. Poor prognosis.'}
    if ea and 0.8 <= ea <= 2.0:
        return {'grade':'Grade II - Pseudonormal','color':'orange',
                'description':'E/A 0.8-2.0. Pseudonormal filling. Elevated filling pressures likely.'}
    if ev.get('diastolic_dysfunction'):
        return {'grade':'Diastolic Dysfunction (ungraded)','color':'yellow',
                'description':'Diastolic dysfunction noted. Further Doppler assessment recommended.'}
    return None


def detect_diseases(echo_text, angio_text, ev, af):
    combined = (echo_text + ' ' + angio_text).lower()
    detected = []

    # --- MITRAL VALVE ---
    mva = ev.get('MVA')
    mv_g = ev.get('MV_mean_G', 0)
    if mva or ev.get('mitral_calcified') or 'mitral' in combined:
        if mva:
            sev, scale, color = get_valve_scale(mva, 'mitral')
            if mva > 6.0:
                desc = f'Mitral valve area {mva} cm2 - ENLARGED/CALCIFIED (Normal 4-6 cm2). Leaflets thickened and calcified.'
            elif mva < 4.0:
                desc = f'Mitral valve area {mva} cm2 - STENOTIC (Normal 4-6 cm2). Reduced opening impairs LA to LV flow.'
                if mva < 1.0: desc += ' SEVERE - balloon valvuloplasty or MVR indicated.'
            else:
                desc = f'Mitral valve area {mva} cm2 - Normal (4-6 cm2).'
            detected.append({'condition':'Mitral Valve Disease','severity':sev,'color':color,
                             'structure':'mitral_valve','measured':f'{mva} cm2','normal':'4-6 cm2',
                             'scale_3d':scale,'description':desc})
        else:
            for cond in ['stenosis','regurgitation','calcification','prolapse','flail','rheumatic']:
                if f'mitral {cond}' in combined or (cond == 'calcification' and ev.get('mitral_calcified')):
                    sev = 'Severe' if 'severe' in combined else 'Moderate' if 'moderate' in combined else 'Mild'
                    color = 'red' if sev=='Severe' else 'orange' if sev=='Moderate' else 'yellow'
                    scale = 1.8 if sev=='Severe' else 1.4 if sev=='Moderate' else 1.2
                    detected.append({'condition':f'Mitral Valve {cond.capitalize()}','severity':sev,
                                     'color':color,'structure':'mitral_valve','measured':'Not quantified',
                                     'normal':'4-6 cm2','scale_3d':scale,
                                     'description':f'Mitral valve {cond} detected. Valve not functioning normally.'})
                    break

    # --- AORTIC VALVE ---
    ava = ev.get('AVA'); vmax = ev.get('AV_Vmax'); mean_g = ev.get('AV_mean_G')
    if ava or vmax or mean_g or ev.get('aortic_calcified') or 'aortic' in combined:
        if ava or vmax or mean_g:
            sev, color, desc = classify_as(ava, vmax, mean_g)
            scale = get_valve_scale(ava, 'aortic')[1] if ava else (1.5 if color=='red' else 1.2)
            detected.append({'condition':'Aortic Valve Disease','severity':sev,'color':color,
                             'structure':'aortic_valve',
                             'measured':f'AVA {ava} cm2' if ava else f'Vmax {vmax} m/s' if vmax else f'MG {mean_g} mmHg',
                             'normal':'AVA 2.5-3.5 cm2 | Vmax <2.5 m/s | MG <20 mmHg',
                             'scale_3d':scale,'description':desc})
        elif ev.get('aortic_calcified') or 'aortic stenosis' in combined:
            detected.append({'condition':'Aortic Valve Stenosis','severity':'Moderate','color':'orange',
                             'structure':'aortic_valve','measured':'Not quantified','normal':'AVA 2.5-3.5 cm2',
                             'scale_3d':1.5,'description':'Aortic valve stenosis. Calcified leaflets restrict outflow.'})

    # --- CAD ---
    cad_score = sum(1 for s in af.get('stenosis',[]) if s['percent'] >= 50)
    if cad_score or any(k in combined for k in ['stenosis','blockage','plaque','occlusion','narrowing']):
        vessels = [f"{s['vessel']} ({s['percent']}%)" for s in af.get('stenosis',[]) if s['percent']>=50]
        sev = 'Severe' if cad_score>=3 else 'Moderate' if cad_score==2 else 'Mild'
        detected.append({'condition':'Coronary Artery Disease (CAD)','severity':sev,
                         'color':'red' if sev=='Severe' else 'orange' if sev=='Moderate' else 'yellow',
                         'structure':'coronary','vessels':vessels,
                         'measured':f'{cad_score} vessel(s) >=50% stenosis','normal':'0% stenosis',
                         'scale_3d':1.0,'description':'Plaque buildup narrowing coronary arteries.'})

    # --- LV FUNCTION ---
    ef = ev.get('EF')
    if ef and ef < 50:
        sev, color, desc = classify_ef(ef)
        detected.append({'condition':'Heart Failure' + (' with Reduced EF' if ef<40 else ' with Mildly Reduced EF'),
                         'severity':sev,'color':color,'structure':'left_ventricle',
                         'measured':f'EF {ef}%','normal':'EF 55-70%','scale_3d':1.0,'description':desc})

    # --- DIASTOLIC DYSFUNCTION ---
    dd = classify_diastolic(ev)
    if dd:
        detected.append({'condition':'Diastolic Dysfunction','severity':dd['grade'],
                         'color':dd['color'],'structure':'left_ventricle',
                         'measured':f"E/A {ev.get('E_A_ratio','?')}",
                         'normal':'E/A 0.8-2.0','scale_3d':1.0,'description':dd['description']})

    # --- HYPERTROPHY ---
    ivs = ev.get('IVS',0); lvpw = ev.get('LVPW',0)
    if ivs > HEART_MODEL['ivs_hypertrophy'] or lvpw > HEART_MODEL['ivs_hypertrophy']:
        scale = round(max(ivs,lvpw)/9.0, 2)
        detected.append({'condition':'Hypertrophic Cardiomyopathy','severity':'Moderate' if max(ivs,lvpw)>15 else 'Mild',
                         'color':'orange' if max(ivs,lvpw)>15 else 'yellow','structure':'left_ventricle',
                         'measured':f'IVS {ivs}mm / LVPW {lvpw}mm','normal':'IVS/LVPW 6-11mm',
                         'scale_3d':scale,'description':f'Wall thickness IVS={ivs}mm, LVPW={lvpw}mm - abnormally thickened (Normal 6-11mm).'})

    # --- DILATED CMP ---
    lvedd = ev.get('LVEDD',0)
    if lvedd > HEART_MODEL['lvedd_dilation']:
        scale = round(lvedd/50.0, 2)
        detected.append({'condition':'Dilated Cardiomyopathy','severity':'Moderate' if lvedd>65 else 'Mild',
                         'color':'orange' if lvedd>65 else 'yellow','structure':'left_ventricle',
                         'measured':f'LVEDD {lvedd}mm','normal':'LVEDD 42-58mm',
                         'scale_3d':scale,'description':f'LV end-diastolic diameter {lvedd}mm - enlarged (Normal 42-58mm).'})

    # --- PULMONARY HYPERTENSION ---
    rvsp = ev.get('RVSP',0)
    if rvsp > HEART_MODEL['rvsp_ph']:
        sev = 'Severe' if rvsp>70 else 'Moderate' if rvsp>50 else 'Mild'
        detected.append({'condition':'Pulmonary Hypertension','severity':sev,
                         'color':'red' if sev=='Severe' else 'orange' if sev=='Moderate' else 'yellow',
                         'structure':'pulmonary_artery','measured':f'RVSP {rvsp} mmHg','normal':'RVSP 15-35 mmHg',
                         'scale_3d':1.0,'description':f'Elevated pulmonary artery pressure RVSP {rvsp} mmHg (Normal 15-35 mmHg).'})

    # --- GLS ---
    gls = ev.get('GLS')
    if gls and gls > -16:
        sev = 'Severely Impaired' if gls>-8 else 'Moderately Impaired' if gls>-12 else 'Mildly Impaired'
        detected.append({'condition':'Impaired Global Longitudinal Strain','severity':sev,
                         'color':'red' if gls>-8 else 'orange' if gls>-12 else 'yellow',
                         'structure':'left_ventricle','measured':f'GLS {gls}%','normal':'GLS -16 to -20%',
                         'scale_3d':1.0,'description':f'GLS {gls}% - {sev}. Important for subclinical LV dysfunction detection.'})

    # --- ARRHYTHMIA ---
    for arr in ['atrial fibrillation','flutter','tachycardia','bradycardia']:
        if arr in combined:
            detected.append({'condition':f'Arrhythmia ({arr.title()})','severity':'Requires evaluation',
                             'color':'yellow','structure':'right_atrium','measured':'ECG correlation needed',
                             'normal':'Sinus rhythm','scale_3d':1.0,
                             'description':f'{arr.title()} detected. Anticoagulation assessment required if AF.'})
            break

    return detected


def build_3d_data(af, diseases, ev):
    structs = {k:{'color':'green','scale':1.0,'label':'Normal'} for k in
               ['left_ventricle','right_ventricle','left_atrium','right_atrium',
                'aorta','pulmonary_artery','LAD','LCX','RCA',
                'mitral_valve','aortic_valve','tricuspid_valve','pulmonary_valve']}
    for d in diseases:
        s = d.get('structure','')
        if s in structs:
            structs[s] = {'color':d['color'],'scale':d.get('scale_3d',1.0),
                          'label':f"{d['severity']} - {d.get('measured','')}"}
        if s == 'coronary':
            for st in af.get('stenosis',[]):
                v = st['vessel']; p = st['percent']
                c = 'yellow' if p<50 else 'orange' if p<70 else 'red'
                sc = round(1.0 - p/200.0, 2)
                if v in structs:
                    structs[v] = {'color':c,'scale':sc,'label':f'{p}% stenosis'}
    ef = ev.get('EF')
    if ef:
        if ef<30:   structs['left_ventricle'] = {'color':'red','scale':1.3,'label':f'Severely Dilated - EF {ef}%'}
        elif ef<40: structs['left_ventricle'] = {'color':'orange','scale':1.2,'label':f'Dilated - EF {ef}%'}
        elif ef<50: structs['left_ventricle'] = {'color':'yellow','scale':1.1,'label':f'Borderline - EF {ef}%'}
    la = ev.get('LA')
    if la and la > 40:
        structs['left_atrium'] = {'color':'orange' if la>50 else 'yellow',
                                  'scale':round(la/32.5,2),'label':f'Enlarged - LA {la}mm (Normal 25-40mm)'}
    return structs


def generate_report(pname, page, echo_text, angio_text, ev, abnorm, af, diseases, structs, vid_summary=''):
    ef = ev.get('EF'); ef_str = f'{ef}%' if ef else 'Not reported'
    L = []
    L.append('='*65)
    L.append('        CARDIAC DIAGNOSTIC REPORT')
    L.append('        Heart Disease Detection System v4.0')
    L.append('='*65)
    L.append(f'  Patient : {pname or "Anonymous"}')
    L.append(f'  Age     : {page or "Not provided"}')
    if vid_summary: L.append(f'  Inputs  : {vid_summary}')
    L.append('')
    L.append('CLINICAL SUMMARY')
    L.append('-'*40)
    if diseases:
        parts = []
        for d in diseases:
            if 'mitral' in d['condition'].lower():
                mva = ev.get('MVA')
                if mva and mva > 6:
                    parts.append(f'Echocardiography reveals severely enlarged and calcified mitral valve (MVA {mva} cm2, Normal 4-6 cm2).')
                elif mva and mva < 4:
                    parts.append(f'Mitral valve stenosis with MVA {mva} cm2 (Normal 4-6 cm2) impairing LA to LV flow.')
                else:
                    parts.append(f'{d["condition"]} - {d["severity"]}.')
            elif 'aortic' in d['condition'].lower():
                vmax = ev.get('AV_Vmax'); mg = ev.get('AV_mean_G'); ava = ev.get('AVA')
                if vmax and vmax > 4.0:
                    parts.append(f'Severe aortic stenosis: peak velocity {vmax} m/s (Bernoulli gradient {round(4*vmax**2)} mmHg). AVR/TAVR evaluation required.')
                elif ava:
                    parts.append(f'Aortic valve disease: AVA {ava} cm2 (Normal 2.5-3.5 cm2) - {d["severity"]}.')
                else:
                    parts.append(f'{d["condition"]} - {d["severity"]}.')
            elif 'coronary' in d['condition'].lower():
                vessels = d.get('vessels',[])
                if vessels:
                    parts.append(f'Angiography shows significant narrowing in {", ".join(vessels)} - {d["severity"]} CAD.')
                else:
                    parts.append(f'Coronary artery disease ({d["severity"]}) identified.')
            elif 'failure' in d['condition'].lower():
                parts.append(f'{"Moderately" if "moderate" in d["severity"].lower() else "Severely"} reduced LV function (EF {ef_str}).')
            elif 'diastolic' in d['condition'].lower():
                parts.append(f'{d["severity"]}. {d["description"]}')
            else:
                parts.append(f'{d["condition"]} - {d["severity"]}.')
        for p in parts: L.append(f'  {p}')
        L.append('')
        L.append(f'  Overall: {diseases[0]["severity"]} cardiac disease. Cardiologist consultation advised.')
    else:
        L.append('  No significant cardiac pathology detected. Cardiac function within normal limits.')
    L.append('')
    L.append('STRUCTURAL MEASUREMENTS vs NORMAL RANGE')
    L.append('-'*40)
    has_m = False
    for d in diseases:
        if d.get('measured') and d.get('normal'):
            has_m = True
            L.append(f'  Structure : {d["condition"]}')
            L.append(f'  Measured  : {d["measured"]}')
            L.append(f'  Normal    : {d["normal"]}')
            L.append(f'  Severity  : {d["severity"]}')
            L.append(f'  Finding   : {d["description"]}')
            L.append('')
    if not has_m: L.append('  No quantitative measurements extracted.\n')
    L.append('ECHOCARDIOGRAPHY FINDINGS')
    L.append('-'*40)
    L.append(f'  Ejection Fraction: {ef_str}')
    if ef:
        ef_v = float(ef)
        interp = ('NORMAL (>=55%)' if ef_v>=55 else 'BORDERLINE LOW (50-54%)' if ef_v>=50
                  else 'MILDLY REDUCED (40-49%)' if ef_v>=40 else 'SIGNIFICANTLY REDUCED (<40%) - Heart Failure Range')
        L.append(f'  -> {interp}')
    if ev:
        L.append('\n  Measured Parameters:')
        for key, val in ev.items():
            if isinstance(val, bool): continue
            if key in NORMAL_ECHO:
                ref = NORMAL_ECHO[key]
                if val < ref['min']:   status = f' LOW (Normal {ref["min"]}-{ref["max"]} {ref["unit"]})'
                elif val > ref['max']: status = f' HIGH (Normal {ref["min"]}-{ref["max"]} {ref["unit"]})'
                else:                  status = ' Normal'
                L.append(f'    {ref["label"]}: {val} {ref["unit"]} {status}')
    L.append('')
    L.append('CORONARY ANGIOGRAPHY FINDINGS')
    L.append('-'*40)
    if af['stenosis']:
        for s in af['stenosis']:
            sev = 'Mild' if s['percent']<50 else 'Moderate' if s['percent']<70 else 'Severe'
            risk = 'low' if s['percent']<50 else 'moderate' if s['percent']<70 else 'HIGH'
            loc = f' ({s["location"]})' if s.get('location') else ''
            L.append(f'  {s["vessel"]}{loc}: {s["percent"]}% stenosis - {sev} (Ischemic risk: {risk})')
            if s.get('territory'):
                L.append(f'    Territory at risk: {", ".join(s["territory"])}')
    else:
        L.append('  No significant coronary stenosis detected.')
    L.append('')
    L.append('3D HEART VISUALIZATION - STRUCTURE STATUS')
    L.append('-'*40)
    em = {'green':'[NORMAL]','yellow':'[MILD]','orange':'[MODERATE]','red':'[SEVERE]'}
    found_abn = False
    for name, info in structs.items():
        if info['color'] != 'green':
            found_abn = True
            L.append(f'  {em.get(info["color"],"[?]")} {name.replace("_"," ").title()}: {info["label"]}')
    if not found_abn: L.append('  [NORMAL] All structures appear within normal limits.')
    L.append('')
    L.append('CLINICAL RECOMMENDATIONS')
    L.append('-'*40)
    recs = []
    ef_v = float(ef) if ef else 100
    if ef_v < 40:
        recs += ['Urgent cardiology referral for heart failure management',
                 'Initiate GDMT: ACE inhibitor/ARB + beta-blocker + MRA']
    if ef_v < 35:
        recs.append('Consider ICD if EF <35% after 3 months GDMT')
    if any(s['percent']>=70 for s in af.get('stenosis',[])):
        recs.append('Urgent revascularisation evaluation - PCI or CABG as appropriate')
    if any(50<=s['percent']<70 for s in af.get('stenosis',[])):
        recs += ['Antiplatelet therapy + high-intensity statin','Functional stress testing']
    for d in diseases:
        cond = d['condition'].lower(); sev = d['severity'].lower()
        if 'mitral' in cond:
            if 'severe' in sev or 'stenot' in sev:
                recs.append('Mitral valve intervention - balloon valvuloplasty or surgical MVR')
            elif 'moderate' in sev:
                recs.append('Serial echocardiography every 6-12 months for mitral surveillance')
        if 'aortic' in cond and ('severe' in sev or 'stenot' in sev):
            recs.append('Aortic valve replacement evaluation (TAVR or surgical AVR)')
        if 'pulmonary hypertension' in cond:
            recs.append('Pulmonary hypertension specialist referral')
        if 'arrhythmia' in cond or 'fibrillation' in cond:
            recs.append('Anticoagulation assessment (CHA2DS2-VASc score) for AF')
    if not recs:
        recs = ['Continue current management and routine follow-up',
                'Lifestyle: heart-healthy diet, 150 min/week exercise, smoking cessation',
                'Annual echocardiogram and fasting lipid panel']
    for r in recs: L.append(f'  -> {r}')
    L.append('')
    L.append('='*65)
    L.append('  WARNING: AI-generated report for clinical decision support.')
    L.append('  Always consult a qualified cardiologist for diagnosis.')
    L.append('='*65)
    return '\n'.join(L)


@app.route('/analyze', methods=['POST'])
def analyze():
    pname = request.form.get('patient_name','')
    page  = request.form.get('patient_age','')
    echo_text  = request.form.get('echo_report','')
    angio_text = request.form.get('angio_report','')
    vid_parts  = []

    for prefix in ['angio','echo']:
        count = int(request.form.get(f'{prefix}_video_count', 0))
        for i in range(count):
            f = request.files.get(f'{prefix}_video_{i}')
            if f and f.filename:
                ext = f.filename.rsplit('.',1)[-1].lower()
                if ext in ALLOWED_VIDEO:
                    fname = secure_filename(f.filename)
                    f.save(os.path.join(app.config['UPLOAD_FOLDER'], fname))
                    vid_parts.append(f'[{prefix.upper()}] {fname}')
                    if prefix == 'angio': angio_text += f' {fname.replace("_"," ")}'
                    else:                 echo_text  += f' {fname.replace("_"," ")}'

    ev       = parse_echo(echo_text)
    abnorm   = evaluate_echo(ev)
    af       = parse_angio(angio_text)
    diseases = detect_diseases(echo_text, angio_text, ev, af)
    structs  = build_3d_data(af, diseases, ev)
    vid_sum  = f'{len(vid_parts)} video(s): {", ".join(vid_parts)}' if vid_parts else ''
    report   = generate_report(pname, page, echo_text, angio_text, ev, abnorm, af, diseases, structs, vid_sum)

    return jsonify({'report':report,'structures':structs,'diseases':diseases,
                    'echo_values':ev,'echo_abnormalities':abnorm,'angio_findings':af})


@app.route('/predict', methods=['POST'])
def predict():
    data = request.get_json() or {}
    ev   = {k:float(v) for k,v in data.items() if isinstance(v,(int,float,str)) and str(v).replace('.','').replace('-','').isdigit()}
    af   = {'stenosis':[],'occlusions':[],'vessels':{}}
    diseases = detect_diseases('','',ev,af)
    structs  = build_3d_data(af,diseases,ev)
    return jsonify({'diseases':[{'condition':d['condition'],'severity':d['severity'],'color':d['color']} for d in diseases],
                    'structures':structs,'model_version':HEART_MODEL['version']})


if __name__ == '__main__':
    app.run(debug=False, port=5000)
