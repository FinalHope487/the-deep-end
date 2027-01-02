// What the sound engine of the endless world gives out, measured at its very end in a real page: node workbench/field-sound-check.mjs
//   every sound that is made from nothing can be heard and none is loud enough to hurt; the long tones leave most of a minute empty; a step
//   sounds of what it falls on; nothing fails.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const port = 8094, server = spawn(process.execPath, [fileURLToPath(new URL('./serve.mjs', import.meta.url)), `--port=${port}`], { stdio: 'ignore' }), browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
let fails = 0; const say = (ok, what, more = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more ? `  ${more}` : ''}`); };
try {
  const page = await browser.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/field.html?seed=28&shot=1`, { waitUntil: 'commit' });
  const got = await page.evaluate(async () => {
    const { FieldAudio } = await import('/js/field-audio.js'), { Music } = await import('/js/field-music.js'), { Sounds } = await import('/js/field-sound.js'), wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
    const audio = new FieldAudio(); audio.volume = 0.6; audio.unlock(); await audio.ctx.resume();
    for (let n = 0; n < 60 && !(audio.buf.step0 && audio.buf.splash1); n++) await wait(100);
    const ear = audio.ctx.createAnalyser(); ear.fftSize = 8192; audio.limit.connect(ear);
    const data = new Float32Array(ear.fftSize), bins = new Float32Array(ear.frequencyBinCount), db = (v) => Math.round(200 * Math.log10(v + 1e-9)) / 10;
    // the loudest it gets while it is listened to, and where the middle of its tones lies
    const hear = async (play, ms) => { let peak = 0, loud = 0, mid = 0; play(); const end = performance.now() + ms; while (performance.now() < end) { await wait(25); ear.getFloatTimeDomainData(data); let q = 0, m = 0; for (const v of data) { q += v * v; m = Math.max(m, Math.abs(v)); } const r = Math.sqrt(q / data.length); peak = Math.max(peak, m); if (r > loud) { loud = r; ear.getFloatFrequencyData(bins); let a = 0, b = 0; bins.forEach((v, k) => { const p = 10 ** (v / 10); a += p * k; b += p; }); mid = (a / b) * (audio.ctx.sampleRate / ear.fftSize); } } return { peak: db(peak), rms: db(loud), mid: Math.round(mid) }; };
    const sounds = new Sounds(audio, 28), music = sounds.music = new Music(audio), out = {};
    out.nothing = await hear(() => {}, 400);
    for (const ground of ['tile', 'stone', 'rough', 'metal']) { out[`step on ${ground}`] = await hear(() => { audio.ground = ground; audio.play('step1', 0.5, 1); }, 350); await wait(500); }
    for (const [name, play, ms] of [['wading to the ankle', () => audio.wade(0.2), 500], ['wading to the hip', () => audio.wade(0.9), 700], ['bump', () => sounds.bump('ring', 2), 400], ['the lamps go', () => sounds.figure('blink'), 1800], ['a row goes out', () => sounds.finale('clack', 1), 700], ['into the black water', () => sounds.body('plunge', true), 1400], ['a hall answers', () => audio.resonate(), 4200]]) { out[name] = await hear(play, ms); await wait(900); }
    await wait(6500);
    for (let zone = 0; zone < 5; zone++) { music.calm = 1; out[`tones of world ${zone + 1}`] = await hear(() => { music.zone = zone; music.wait = 0; music.quiet = 0; const t = setInterval(() => music.update(0.05, { zone }), 50); setTimeout(() => clearInterval(t), 7000); }, 7600); music.out.gain.cancelScheduledValues(0); music.out.gain.value = 0; music.out.gain.goal = 0; await wait(900); }
    // ten minutes of each, reckoned and not waited for: what share of the time a tone is up
    const share = []; for (let zone = 0; zone < 5; zone++) { const m = new Music(audio); let up = 0, t = 0, till = 0; m.bus = () => audio.ctx.createGain(); m.ctx = audio.ctx; m.tone = (W, hz, g, w = 0) => { till = Math.max(till, t + w + W.env[0] + W.env[1] + W.env[2] * 0.6); }; m.pipe = () => { till = Math.max(till, t + 3); }; for (; t < 600; t += 0.1) { m.update(0.1, { zone }); if (t < till) up++; } share.push(Math.round(up / 60)); }
    return { out, share, failed: audio.failed };
  });
  for (const [name, v] of Object.entries(got.out)) if (name !== 'nothing') say(v.peak < -0.5 && v.rms > -58, name, `peak ${v.peak} dB, loudest ${v.rms} dB, about ${v.mid} Hz`);
  const at = (g) => got.out[`step on ${g}`].mid;
  say(new Set(['tile', 'stone', 'rough', 'metal'].map((g) => Math.round(at(g) / 60))).size >= 3 && at('stone') < at('tile'), 'a step tells what it falls on', ['tile', 'stone', 'rough', 'metal'].map((g) => `${g} ${at(g)} Hz`).join(', '));
  say(got.share.every((v) => v < 68), 'the long tones leave room', `up for ${got.share.join('% ')}% of ten minutes`);
  say(!got.failed && !errors.length, 'nothing failed', errors.join(' | '));
} finally { await browser.close(); server.kill(); }
console.log(`FAILS ${fails}`); process.exitCode = fails ? 1 : 0;
