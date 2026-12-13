'use strict';

/* ================= CONFIG ================= */
const CONFIG = {
  API_BASE: 'https://insurance-cost-pradiction.onrender.com',
  TIMEOUT_MS: 15000,
  // Score ranges that decide the background theme
  LOW_MAX: 8000,      // below this -> "low" theme (amber-coral, energetic)
  MID_MAX: 20000,     // below this -> "mid" theme (blue-indigo, calm); above -> "high" (green-teal, relaxed)
  GAUGE_MAX: 50000,   // value that fills the gauge completely
  INVERT_THEME: false, // true = swap low/high themes (e.g. green for cheaper cost)
  CURRENCY: 'USD',
  LOCALE: 'en-US',
};

const THEMES = {
  idle: { speed: 0.45 },
  low:  { speed: 1.9,  label: 'Lower range',  note: 'Your estimate sits at the lower end of what the model predicts.' },
  mid:  { speed: 0.85, label: 'Middle range', note: 'Your estimate sits in the middle of the model’s range.' },
  high: { speed: 0.3,  label: 'Higher range', note: 'Your estimate sits at the higher end of what the model predicts.' },
};

/* ================= DOM ================= */
const $ = (s, el = document) => el.querySelector(s);
const form = $('#predict-form');
const btn = $('#submit-btn');
const banner = $('#banner');
const states = { empty: $('#state-empty'), loading: $('#state-loading'), result: $('#state-result') };
const scoreEl = $('#score');
const chip = $('#range-chip');
const note = $('#range-note');
const gaugeFill = $('#gauge-fill');

const money = new Intl.NumberFormat(CONFIG.LOCALE, { style: 'currency', currency: CONFIG.CURRENCY, maximumFractionDigits: 2 });

/* ================= Helpers ================= */
function showState(name) {
  Object.entries(states).forEach(([k, el]) => (el.hidden = k !== name));
  if (name === 'result') {
    states.result.classList.remove('pop');
    void states.result.offsetWidth; // restart animation
    states.result.classList.add('pop');
  }
}

function showBanner(msg) { banner.textContent = msg; banner.hidden = false; }
function clearErrors() {
  banner.hidden = true;
  document.querySelectorAll('.err').forEach((p) => (p.textContent = ''));
  document.querySelectorAll('.field.invalid').forEach((f) => f.classList.remove('invalid'));
}
function setFieldError(name, msg) {
  const p = document.querySelector(`.err[data-for="${name}"]`);
  if (!p) return false;
  p.textContent = msg;
  p.closest('.field').classList.add('invalid');
  return true;
}

/* ================= Validation (mirrors the Pydantic rules) ================= */
function readForm() {
  const fd = new FormData(form);
  return {
    age: fd.get('age') === '' ? null : Number(fd.get('age')),
    sex: fd.get('sex'),
    bmi: fd.get('bmi') === '' ? null : Number(fd.get('bmi')),
    children: fd.get('children') === '' ? null : Number(fd.get('children')),
    smoker: fd.get('smoker'),
    region: fd.get('region'),
  };
}

function validate(d) {
  const errs = {};
  if (d.age === null || Number.isNaN(d.age)) errs.age = 'Enter your age.';
  else if (!Number.isInteger(d.age) || d.age <= 10 || d.age > 100) errs.age = 'Age must be a whole number from 11 to 100.';

  if (d.bmi === null || Number.isNaN(d.bmi)) errs.bmi = 'Enter your BMI.';
  else if (d.bmi <= 0) errs.bmi = 'BMI must be greater than 0.';

  if (d.children === null || Number.isNaN(d.children)) errs.children = 'Enter the number of children.';
  else if (!Number.isInteger(d.children) || d.children < 0) errs.children = 'Children must be 0 or more.';

  if (!d.sex) errs.sex = 'Choose one option.';
  if (!d.smoker) errs.smoker = 'Choose one option.';
  if (!d.region) errs.region = 'Choose a region.';
  return errs;
}

/* ================= API ================= */
async function predict(payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CONFIG.TIMEOUT_MS);
  try {
    const res = await fetch(`${CONFIG.API_BASE}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON body */ }

    if (!res.ok) {
      const err = new Error('Request failed');
      err.status = res.status;
      err.detail = data && data.detail;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function handleApiError(err) {
  if (err.name === 'AbortError') {
    showBanner('The server took too long to respond. Check that uvicorn is running, then try again.');
  } else if (err.status === 422 && Array.isArray(err.detail)) {
    const leftovers = [];
    err.detail.forEach((e) => {
      const field = e.loc && e.loc[e.loc.length - 1];
      if (!setFieldError(field, e.msg)) leftovers.push(e.msg);
    });
    showBanner(leftovers.length ? leftovers.join(' ') : 'Some values were rejected. Fix the highlighted fields and try again.');
  } else if (err.status) {
    const msg = typeof err.detail === 'string' ? err.detail : `The server returned an error (${err.status}).`;
    showBanner(`${msg} Please try again.`);
  } else {
    showBanner(`Can’t reach the API at ${CONFIG.API_BASE}. Start it with “uvicorn main:app --port 3000 --reload” and try again.`);
  }
}

/* ================= Result + theme ================= */
function themeFor(value) {
  let t = value < CONFIG.LOW_MAX ? 'low' : value < CONFIG.MID_MAX ? 'mid' : 'high';
  if (CONFIG.INVERT_THEME && t !== 'mid') t = t === 'low' ? 'high' : 'low';
  return t;
}

function applyTheme(name) {
  document.body.classList.remove('theme-idle', 'theme-low', 'theme-mid', 'theme-high');
  document.body.classList.add(`theme-${name}`);
  motion.target = THEMES[name].speed;
}

function countUp(el, to, ms = 1000) {
  const start = performance.now();
  const ease = (x) => 1 - Math.pow(1 - x, 3);
  (function tick(now) {
    const p = Math.min(1, (now - start) / ms);
    el.textContent = money.format(to * ease(p));
    if (p < 1) requestAnimationFrame(tick);
  })(start);
}

function showResult(value) {
  const key = themeFor(value);
  const range = value < CONFIG.LOW_MAX ? 'low' : value < CONFIG.MID_MAX ? 'mid' : 'high'; // copy follows the real range
  chip.textContent = THEMES[range].label;
  note.textContent = THEMES[range].note;
  showState('result');
  scoreEl.textContent = money.format(0);
  gaugeFill.style.width = '0%';
  applyTheme(key);
  requestAnimationFrame(() => {
    countUp(scoreEl, value);
    gaugeFill.style.width = `${Math.min(100, (value / CONFIG.GAUGE_MAX) * 100)}%`;
  });
}

/* ================= Submit ================= */
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors();

  const data = readForm();
  const errs = validate(data);
  if (Object.keys(errs).length) {
    Object.entries(errs).forEach(([k, m]) => setFieldError(k, m));
    const first = document.querySelector('.field.invalid input');
    if (first) first.focus();
    return;
  }

  btn.disabled = true;
  btn.classList.add('loading');
  $('.btn-label').textContent = 'Estimating…';
  showState('loading');

  try {
    const out = await predict(data);
    if (!out || typeof out.predicted_charges !== 'number') throw new Error('Unexpected response');
    showResult(out.predicted_charges);
  } catch (err) {
    showState('empty');
    handleApiError(err.status || err.name === 'AbortError' ? err : { message: err.message });
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
    $('.btn-label').textContent = 'Estimate my cost';
  }
});

// Clear a field's error as soon as the user edits it
form.addEventListener('input', (e) => {
  const f = e.target.closest('.field');
  if (!f) return;
  f.classList.remove('invalid');
  const p = f.querySelector('.err');
  if (p) p.textContent = '';
});

// Children stepper
const kids = $('#children');
$('#child-minus').addEventListener('click', () => { kids.value = Math.max(0, (Number(kids.value) || 0) - 1); });
$('#child-plus').addEventListener('click', () => { kids.value = (Number(kids.value) || 0) + 1; });

/* ================= Live background ================= */
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const motion = { speed: THEMES.idle.speed, target: THEMES.idle.speed };

const blobs = [...document.querySelectorAll('.blob')];
const blobCfg = [
  { f: 0.11, rx: 0.22, ry: 0.18, ph: 0.0 },
  { f: 0.08, rx: 0.20, ry: 0.26, ph: 2.1 },
  { f: 0.14, rx: 0.26, ry: 0.16, ph: 4.2 },
];

const canvas = $('#particles');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, dpr = 1;
let dots = [];

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = canvas.clientWidth; H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const count = Math.round(Math.min(90, (W * H) / 16000));
  dots = Array.from({ length: count }, () => ({
    x: Math.random() * W, y: Math.random() * H,
    r: 0.8 + Math.random() * 2.2,
    v: 8 + Math.random() * 22,
    sway: Math.random() * Math.PI * 2,
    a: 0.15 + Math.random() * 0.4,
  }));
}
window.addEventListener('resize', resize);
resize();

let t = 0, last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  // Ease motion speed towards the theme's target over ~1.5s so mood changes feel continuous
  motion.speed += (motion.target - motion.speed) * (1 - Math.exp(-dt * 2.4));
  const s = reduceMotion ? motion.speed * 0.12 : motion.speed;
  t += dt * s;

  blobs.forEach((b, i) => {
    const c = blobCfg[i];
    const x = Math.sin(t * c.f * 6.283 + c.ph) * c.rx * window.innerWidth;
    const y = Math.cos(t * c.f * 6.283 * 0.8 + c.ph) * c.ry * window.innerHeight;
    b.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  });

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  for (const d of dots) {
    d.y -= d.v * s * dt;
    d.sway += dt * s * 0.8;
    if (d.y < -5) { d.y = H + 5; d.x = Math.random() * W; }
    ctx.globalAlpha = d.a;
    ctx.beginPath();
    ctx.arc(d.x + Math.sin(d.sway) * 14, d.y, d.r, 0, 6.283);
    ctx.fill();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
