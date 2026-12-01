// ops.js — the process catalogue.
// engine 'cdp'    : CDP command-line programs (real CDP code)
// engine 'csound' : a generated .csd run by the real Csound engine (csound-cli)
// engine 'chuck'  : a generated .ck script run by the real ChucK VM (adc = the sound)
// Sliders marked ramp:true can glide from a start value to an end value over the render.

const R = (p, k) => [p[k], p[k + '2'] != null ? p[k + '2'] : p[k]];          // [start, end]
const avg = (p, k) => (R(p, k)[0] + R(p, k)[1]) / 2;
const kl = (name, p, k) => { const [a, b] = R(p, k); return `${name} line ${a}, p3, ${b}`; };

// ---------- Csound helpers ----------
const csd = (ctx, orc, dur) => `<CsoundSynthesizer>
<CsOptions>
-o out.wav -W -f --nodisplays -d -m0
</CsOptions>
<CsInstruments>
sr = ${ctx.sr}
ksmps = 32
nchnls = 1
0dbfs = 1
seed 0
giA ftgen 0, 0, 0, 1, "in.wav", 0, 0, 1
${ctx.hasB ? 'giB ftgen 0, 0, 0, 1, "b.wav", 0, 0, 1' : ''}
giSine ftgen 0, 0, 8192, 10, 1
${orc}
</CsInstruments>
<CsScore>
i1 0 ${dur.toFixed(4)}
e
</CsScore>
</CsoundSynthesizer>
`;
// pitch follower shared by several voices: holds the last good pitch through silence/noise
const PITCH = `
 kcpsraw, kdb ptrack ain, 1024
 krms rms ain
 kcps init 110
 if (krms > 0.005 && kcpsraw > 40 && kcpsraw < 1600) then
  kcps = kcpsraw
 endif
 kcps portk kcps, 0.04`;

const csoundOp = o => ({ engine: 'csound', ...o,
  build: (p, ctx) => { const d = o.outDur ? o.outDur(ctx.dur, p, ctx) : ctx.dur;
    return { files: { 'job.csd': csd(ctx, o.orc(p, ctx), d) }, argv: ['csound', 'job.csd'], dur: d }; } });

// ---------- ChucK helpers ----------
// The sound arrives on adc; scripts record it into LiSa first (that part is trimmed off the output).
const chuckOp = o => ({ engine: 'chuck', ...o,
  build: (p, ctx) => {
    const n = Math.round(ctx.dur * ctx.sr);
    const est = o.outDur ? o.outDur(ctx.dur, p) : ctx.dur;
    return { files: { 'job.ck': o.ck }, dur: est,
      argv: ['chuck', 'job.ck', 'in.wav', 'out.wav', (ctx.dur + est * 1.5 + 5).toFixed(3), ctx.dur.toFixed(6), n, est.toFixed(4), ...o.args(p)] };
  } });

const VOWELS = { // bass formants (Hz / dB / bandwidth Hz): a e i o u
  f: [[600, 1040, 2250, 2450, 2750], [400, 1620, 2400, 2800, 3100], [250, 1750, 2600, 3050, 3340], [400, 750, 2400, 2600, 2900], [350, 600, 2400, 2675, 2950]],
  a: [[0, -7, -9, -9, -20], [0, -12, -9, -12, -18], [0, -30, -16, -22, -28], [0, -11, -21, -20, -40], [0, -20, -32, -28, -36]],
  b: [[60, 70, 110, 120, 130], [40, 80, 100, 120, 120], [60, 90, 100, 120, 120], [40, 80, 100, 120, 120], [40, 80, 100, 120, 120]],
};
const vtab = (name, key, i) => `${name} ftgen 0, 0, 8, -2, ${[0, 1, 2, 3, 4].map(v => VOWELS[key][v][i]).join(', ')}, ${VOWELS[key][4][i]}, ${VOWELS[key][4][i]}, ${VOWELS[key][4][i]}`;

export const OPS = {
  // ======================= CDP =======================
  repeat: { engine: 'cdp', lang: 'CDP', group: 'Waveset', domain: 'wav', label: 'Repeat',
    desc: 'Repeats each group of wavecycles. Stretches time with a glitchy, stepped texture.',
    params: [{ k: 'mult', label: 'Repeats', min: 1, max: 16, step: 1, def: 3, ramp: true },
             { k: 'cycles', label: 'Cycles per group', min: 1, max: 64, step: 1, def: 2, ramp: true }],
    args: (i, o, p) => ['distort', 'repeat', i, o, p.mult, '-c' + p.cycles], dur: (d, p) => d * p.avg.mult },
  reverse: { engine: 'cdp', lang: 'CDP', group: 'Waveset', domain: 'wav', label: 'Reverse',
    desc: 'Reverses groups of wavecycles in place. Small groups add buzz; large groups smear.',
    params: [{ k: 'cycles', label: 'Cycles per group', min: 1, max: 128, step: 1, def: 6, ramp: true }],
    args: (i, o, p) => ['distort', 'reverse', i, o, p.cycles] },
  omit: { engine: 'cdp', lang: 'CDP', group: 'Waveset', domain: 'wav', label: 'Omit',
    desc: 'Silences A out of every B wavecycles. Gives a gated, decimated sound.',
    params: [{ k: 'a', label: 'Silence (A)', min: 1, max: 15, step: 1, def: 1, ramp: true },
             { k: 'b', label: 'Out of every (B)', min: 2, max: 16, step: 1, def: 3 }],
    fix: p => { if (p.a >= p.b) p.a = p.b - 1; if (p.a2 != null && p.a2 >= p.b) p.a2 = p.b - 1; },
    args: (i, o, p) => ['distort', 'omit', i, o, p.a, p.b] },
  interpolate: { engine: 'cdp', lang: 'CDP', group: 'Waveset', domain: 'wav', label: 'Interpolate',
    desc: 'Repeats each wavecycle and morphs between neighbours. Gives a smooth, liquid time-stretch.',
    params: [{ k: 'mult', label: 'Repeats', min: 1, max: 16, step: 1, def: 4, ramp: true }],
    args: (i, o, p) => ['distort', 'interpolate', i, o, p.mult], dur: (d, p) => d * p.avg.mult },
  shuffle: { engine: 'cdp', lang: 'CDP', group: 'Waveset', domain: 'wav', label: 'Shuffle',
    desc: 'Reorders wavecycles by a pattern. "abcd-dcba" reverses each group of 4; letters can be dropped or doubled.',
    params: [{ k: 'pattern', label: 'Pattern', type: 'text', def: 'abcd-dbca' },
             { k: 'cycles', label: 'Cycles per letter', min: 1, max: 32, step: 1, def: 1, ramp: true }],
    args: (i, o, p) => ['distort', 'shuffle', i, o, p.pattern, '-c' + p.cycles],
    dur: (d, p) => { const [x, y] = String(p.pattern).split('-'); return x && y ? d * y.length / x.length : d; } },
  average: { engine: 'cdp', lang: 'CDP', group: 'Waveset', domain: 'wav', label: 'Average',
    desc: 'Averages the waveshape over N wavecycles. Gives a rounded, vowel-like blur.',
    params: [{ k: 'cycles', label: 'Cycles', min: 2, max: 64, step: 1, def: 8, ramp: true }],
    args: (i, o, p) => ['distort', 'average', i, o, p.cycles] },
  stretch: { engine: 'cdp', lang: 'CDP', group: 'Spectral', domain: 'ana', label: 'Stretch',
    desc: 'Phase-vocoder time-stretch with pitch unchanged. Values below 1 compress.',
    params: [{ k: 'factor', label: 'Stretch ×', min: 0.25, max: 16, step: 0.05, def: 4, ramp: true }],
    args: (i, o, p) => ['stretch', 'time', '1', i, o, p.factor], dur: (d, p) => d * p.avg.factor },
  blur: { engine: 'cdp', lang: 'CDP', group: 'Spectral', domain: 'ana', label: 'Blur',
    desc: 'Averages the spectrum over N analysis windows. Smears sound into clouds and drones.',
    params: [{ k: 'windows', label: 'Windows', min: 1, max: 500, step: 1, def: 40, ramp: true }],
    args: (i, o, p) => ['blur', 'blur', i, o, p.windows] },

  // ======================= Csound =======================
  partikkel: csoundOp({ lang: 'Csound', label: 'Partikkel cloud',
    desc: "Csound's all-in-one granular engine. Scans through the sound with grains whose rate, size and pitch scatter you control.",
    params: [
      { k: 'len', label: 'Length ×', min: 0.25, max: 8, step: 0.05, def: 2 },
      { k: 'dens', label: 'Grains / second', min: 2, max: 300, step: 1, def: 40, ramp: true },
      { k: 'size', label: 'Grain size (ms)', min: 5, max: 600, step: 1, def: 80, ramp: true },
      { k: 'rand', label: 'Timing randomness', min: 0, max: 1, step: 0.01, def: 0.5, ramp: true },
      { k: 'scat', label: 'Pitch scatter (semitones)', min: 0, max: 24, step: 0.1, def: 0, ramp: true },
      { k: 'trans', label: 'Transpose (semitones)', min: -24, max: 24, step: 0.1, def: 0, ramp: true },
      { k: 'jit', label: 'Position jitter (s)', min: 0, max: 2, step: 0.01, def: 0.05, ramp: true },
    ],
    outDur: (d, p) => d * p.len, dur: (d, p) => d * p.len,
    orc: p => `
giRise ftgen 0, 0, 8193, 19, 0.5, 1, 270, 1
giFall ftgen 0, 0, 8193, 19, 0.5, 1, 90, 1
giCos ftgen 0, 0, 8193, 9, 1, 1, 90
giDist ftgen 0, 0, 32768, 7, 0, 32768, 1
instr 1
 iLen = ftlen(giA) / sr
 ${kl('kdens', p, 'dens')}
 ${kl('ksize', p, 'size')}
 ${kl('krand', p, 'rand')}
 ${kl('kscat', p, 'scat')}
 ${kl('ktr', p, 'trans')}
 ${kl('kjit', p, 'jit')}
 apos line 0, p3, 1
 kj randh kjit / iLen, kdens
 apos wrap apos + kj, 0, 1
 kkey randh kscat, kdens
 kkey = semitone(kkey)
 kwf = (sr / ftlen(giA)) * semitone(ktr)
 agf upsamp kdens
 async init 0
 afm init 0
 a1 partikkel agf, krand, giDist, async, 0, -1, giRise, giFall, 0, 0.5, ksize, 1, -1, kwf, 0, -1, -1, afm, -1, -1, giCos, kdens, 1, 1, -1, 0, giA, giA, giA, giA, -1, apos, apos, apos, apos, kkey, kkey, kkey, kkey, 500
 out a1 * 0.5
endin` }),

  fof: csoundOp({ lang: 'Csound', label: 'FOF voice',
    desc: 'Tracks the pitch and loudness of the sound and sings it back with FOF formant grains. Glide the vowel for a→e→i→o→u.',
    params: [
      { k: 'vowel', label: 'Vowel (0 a, 1 e, 2 i, 3 o, 4 u)', min: 0, max: 4, step: 0.01, def: 0, ramp: true },
      { k: 'shift', label: 'Pitch shift (semitones)', min: -24, max: 24, step: 0.1, def: 0, ramp: true },
      { k: 'oct', label: 'Octaviation', min: 0, max: 3, step: 0.01, def: 0, ramp: true },
      { k: 'bw', label: 'Formant width ×', min: 0.25, max: 6, step: 0.05, def: 1, ramp: true },
      { k: 'mix', label: 'Original sound mix', min: 0, max: 1, step: 0.01, def: 0, ramp: true },
    ],
    orc: p => `
giSig ftgen 0, 0, 1024, 19, 0.5, 0.5, 270, 0.5
${[0, 1, 2, 3, 4].map(i => [vtab('giF' + i, 'f', i), vtab('giA' + i + 'db', 'a', i), vtab('giB' + i, 'b', i)].join('\n')).join('\n')}
instr 1
 ain diskin2 "in.wav", 1
 ${PITCH}
 ${kl('kv', p, 'vowel')}
 ${kl('ksh', p, 'shift')}
 ${kl('koct', p, 'oct')}
 ${kl('kbw', p, 'bw')}
 ${kl('kmix', p, 'mix')}
 kenv port krms, 0.02
 kf0 = kcps * semitone(ksh)
 asum = 0
${[0, 1, 2, 3, 4].map(i => ` kF${i} tablei kv, giF${i}
 kA${i} tablei kv, giA${i}db
 kB${i} tablei kv, giB${i}
 a${i} fof ampdb(kA${i}), kf0, kF${i}, koct, kB${i} * kbw, 0.003, 0.02, 0.007, 120, giSine, giSig, p3
 asum += a${i}`).join('\n')}
 out asum * kenv * 2 * (1 - kmix) + ain * kmix
endin` }),

  scanned: csoundOp({ lang: 'Csound', label: 'Scanned string',
    desc: 'The sound pushes a simulated mass-spring string (scanned synthesis), which is played back at the sound\'s own pitch.',
    params: [
      { k: 'mass', label: 'Mass', min: 1, max: 20, step: 0.1, def: 3, ramp: true },
      { k: 'stif', label: 'Stiffness', min: 0.01, max: 0.5, step: 0.005, def: 0.1, ramp: true },
      { k: 'damp', label: 'Damping', min: -0.1, max: -0.001, step: 0.001, def: -0.01, ramp: true },
      { k: 'push', label: 'Excitation', min: 0.01, max: 2, step: 0.01, def: 0.3, ramp: true },
      { k: 'shift', label: 'Pitch shift (semitones)', min: -24, max: 24, step: 0.1, def: -12, ramp: true },
      { k: 'mix', label: 'Original sound mix', min: 0, max: 1, step: 0.01, def: 0, ramp: true },
    ],
    orc: p => `
giInit ftgen 0, 0, 128, 7, 0, 64, 1, 64, 0
giMass ftgen 0, 0, 128, -7, 1, 128, 1
giCentr ftgen 0, 0, 128, -7, 0, 128, 2
giDampT ftgen 0, 0, 128, -7, 1, 128, 1
giVel ftgen 0, 0, 128, -7, 0, 128, 0
giTraj ftgen 0, 0, 128, -7, 0, 128, 127
giStif ftgen 0, 0, 16384, -2, 0
instr 1
 ii = 0
 while ii < 128 do
  tableiw 1, ii * 128 + ((ii + 1) % 128), giStif
  tableiw 1, ((ii + 1) % 128) * 128 + ii, giStif
  ii += 1
 od
 ain diskin2 "in.wav", 1
 ${PITCH}
 ${kl('kmass', p, 'mass')}
 ${kl('kstif', p, 'stif')}
 ${kl('kdamp', p, 'damp')}
 ${kl('kpush', p, 'push')}
 ${kl('ksh', p, 'shift')}
 ${kl('kmix', p, 'mix')}
 scanu giInit, 0.01, giVel, giMass, giStif, giCentr, giDampT, kmass, kstif, 0.1, kdamp, 0.1, 0.9, 0, 0, ain * kpush, 0, 7
 a1 scans 0.5, kcps * semitone(ksh), giTraj, 7
 a1 dcblock2 a1
 a1 clip a1, 0, 1
 out a1 * (1 - kmix) + ain * kmix
endin` }),

  // ======================= SuperCollider =======================
  gendy: csoundOp({ lang: 'SuperCollider', label: 'Gendy',
    desc: "Xenakis's dynamic stochastic synthesis (SuperCollider's Gendy1, run through Csound's port of the same algorithm). A random-walking waveform follows the sound's pitch and loudness.",
    params: [
      { k: 'ampscl', label: 'Amplitude chaos', min: 0, max: 1, step: 0.01, def: 0.5, ramp: true },
      { k: 'durscl', label: 'Time chaos', min: 0, max: 1, step: 0.01, def: 0.5, ramp: true },
      { k: 'spread', label: 'Pitch freedom (octaves)', min: 0, max: 3, step: 0.05, def: 0.25, ramp: true },
      { k: 'shift', label: 'Pitch shift (semitones)', min: -36, max: 24, step: 0.1, def: 0, ramp: true },
      { k: 'points', label: 'Breakpoints per cycle', min: 3, max: 32, step: 1, def: 12 },
      { k: 'dist', label: 'Distribution (0 linear … 6 sinus)', min: 0, max: 6, step: 1, def: 1 },
      { k: 'mix', label: 'Original sound mix', min: 0, max: 1, step: 0.01, def: 0, ramp: true },
    ],
    orc: p => `
instr 1
 ain diskin2 "in.wav", 1
 ${PITCH}
 ${kl('kas', p, 'ampscl')}
 ${kl('kds', p, 'durscl')}
 ${kl('ksp', p, 'spread')}
 ${kl('ksh', p, 'shift')}
 ${kl('kmix', p, 'mix')}
 kf = kcps * semitone(ksh)
 kmin = kf / pow(2, ksp)
 kmax = kf * pow(2, ksp)
 kenv port krms, 0.02
 a1 gendy 1, ${p.dist}, ${p.dist}, 1, 1, kmin, kmax, kas, kds, ${p.points}, ${p.points}
 a1 dcblock2 a1
 out a1 * kenv * 3 * (1 - kmix) + ain * kmix
endin` }),

  pattern: csoundOp({ lang: 'SuperCollider', label: 'Pattern slicer',
    desc: "SuperCollider's Pseq/Prand idea: cuts the sound into slices and re-sequences them, with stutters and reversals.",
    params: [
      { k: 'slices', label: 'Slices', min: 2, max: 64, step: 1, def: 16 },
      { k: 'rnd', label: 'Prand ↔ Pseq (1 = fully random)', min: 0, max: 1, step: 0.01, def: 0.5 },
      { k: 'gate', label: 'Gate (slice length played)', min: 0.1, max: 1, step: 0.01, def: 1 },
      { k: 'stut', label: 'Stutter chance', min: 0, max: 1, step: 0.01, def: 0.2 },
      { k: 'rev', label: 'Reverse chance', min: 0, max: 1, step: 0.01, def: 0.15 },
      { k: 'len', label: 'Length ×', min: 0.25, max: 8, step: 0.05, def: 1 },
      { k: 'seed', label: 'Seed', min: 1, max: 999, step: 1, def: 7 },
    ],
    outDur: (d, p) => d * p.len + 0.2, dur: (d, p) => d * p.len + 0.2,
    orc: p => `
instr 1
 seed ${p.seed}
 iLen = ftlen(giA) / sr
 iN = ${p.slices}
 iSl = iLen / iN
 it = 0
 iidx = 0
 while it < p3 - 0.2 do
  if random:i(0, 1) < ${p.rnd} then
   iidx = int(random:i(0, iN - 0.001))
  endif
  ireps = 1
  idur = iSl
  if random:i(0, 1) < ${p.stut} then
   ireps = int(random:i(2, 5))
   idur = iSl / ireps
  endif
  irv = (random:i(0, 1) < ${p.rev} ? 1 : 0)
  ir = 0
  while ir < ireps do
   event_i "i", 2, it, idur * ${p.gate}, iidx * iSl, irv
   it += idur
   ir += 1
  od
  iidx = (iidx + 1) % iN
 od
endin
instr 2
 iSt = p4 * sr
 iEnd = iSt + p3 * sr
 if p5 == 1 then
  aph line iEnd, p3, iSt
 else
  aph line iSt, p3, iEnd
 endif
 a1 tablei aph, giA
 aenv linseg 0, 0.003, 1, p3 - 0.006, 1, 0.003, 0
 out a1 * aenv
endin` }),

  // ======================= ChucK =======================
  lisa: chuckOp({ lang: 'ChucK', label: 'LiSa clouds',
    desc: "ChucK's LiSa live sampler: many voices replay random spots of the sound at random speeds, forwards and backwards.",
    params: [
      { k: 'len', label: 'Length ×', min: 0.25, max: 8, step: 0.05, def: 2 },
      { k: 'dens', label: 'Events / second', min: 1, max: 60, step: 0.5, def: 8, ramp: true },
      { k: 'rate', label: 'Speed spread ×', min: 1, max: 4, step: 0.05, def: 2, ramp: true },
      { k: 'rev', label: 'Backwards chance', min: 0, max: 1, step: 0.01, def: 0.5, ramp: true },
      { k: 'glen', label: 'Voice length (ms)', min: 20, max: 2000, step: 5, def: 300, ramp: true },
      { k: 'voices', label: 'Max voices', min: 1, max: 32, step: 1, def: 12 },
    ],
    outDur: (d, p) => d * p.len + avg(p, 'glen') / 1000 + 0.1, dur: (d, p) => d * p.len,
    args: p => [...R(p, 'dens'), ...R(p, 'rate'), ...R(p, 'rev'), ...R(p, 'glen'), p.voices, p.len],
    ck: `// LiSa clouds — args: N outEst dens0 dens1 rate0 rate1 rev0 rev1 glen0 glen1 voices len
adc => LiSa lisa => dac;
Std.atoi(me.arg(0)) => int N;
Std.atof(me.arg(2)) => float d0; Std.atof(me.arg(3)) => float d1;
Std.atof(me.arg(4)) => float r0; Std.atof(me.arg(5)) => float r1;
Std.atof(me.arg(6)) => float v0; Std.atof(me.arg(7)) => float v1;
Std.atof(me.arg(8)) => float g0; Std.atof(me.arg(9)) => float g1;
Std.atoi(me.arg(10)) => int voices; Std.atof(me.arg(11)) => float len;
N::samp => lisa.duration; 1 => lisa.record; N::samp => now; 0 => lisa.record;
voices => lisa.maxVoices; 0.6 => lisa.gain;
now => time t0; (N * len)::samp => dur total;
fun float lerp(float a, float b) { return a + (b - a) * ((now - t0) / total); }
fun void kill(int v, dur d) { d => now; lisa.rampDown(v, d * 0.25); d * 0.25 => now; }
while (now < t0 + total) {
  lisa.getVoice() => int v;
  if (v > -1) {
    Math.pow(lerp(r0, r1), Math.random2f(-1, 1)) => float rt;
    if (Math.randomf() < lerp(v0, v1)) -rt => rt;
    lisa.loop(v, 1);
    lisa.rate(v, rt);
    lisa.playPos(v, Math.random2f(0, 1) * N::samp);
    lerp(g0, g1)::ms => dur gl;
    lisa.rampUp(v, gl * 0.25);
    spork ~ kill(v, gl);
  }
  (1.0 / lerp(d0, d1))::second * Math.random2f(0.5, 1.5) => now;
}
lerp(g0, g1)::ms * 1.3 => now;` }),

  timed: chuckOp({ lang: 'ChucK', label: 'Strongly-timed stutter',
    desc: "ChucK's sample-accurate time as a material: each slice retriggers with every repeat shorter (or longer) than the last, so rolls accelerate or slow down.",
    params: [
      { k: 'slice', label: 'Slice (ms)', min: 10, max: 1000, step: 1, def: 180, ramp: true },
      { k: 'reps', label: 'Repeats per slice', min: 1, max: 32, step: 1, def: 6 },
      { k: 'ratio', label: 'Time ratio per repeat', min: 0.5, max: 1.5, step: 0.01, def: 0.8, ramp: true },
      { k: 'step', label: 'Advance (× slice)', min: 0.25, max: 4, step: 0.05, def: 1, ramp: true },
      { k: 'pitch', label: 'Pitch follows time (0–1)', min: 0, max: 1, step: 0.01, def: 0, ramp: true },
    ],
    outDur: (d, p) => {
      const sl = avg(p, 'slice') / 1000, r = avg(p, 'ratio'), st = avg(p, 'step'), n = p.reps;
      const ev = Math.max(1, Math.ceil(d / (sl * st))), per = Math.abs(r - 1) < 1e-3 ? sl * n : sl * (1 - Math.pow(r, n)) / (1 - r);
      return Math.min(ev * per, 600);
    },
    dur: null,
    args: p => [...R(p, 'slice'), p.reps, ...R(p, 'ratio'), ...R(p, 'step'), ...R(p, 'pitch')],
    ck: `// strongly-timed stutter — args: N outEst slice0 slice1 reps ratio0 ratio1 step0 step1 pitch0 pitch1
adc => LiSa lisa => dac;
Std.atoi(me.arg(0)) => int N;
Std.atof(me.arg(2)) => float s0; Std.atof(me.arg(3)) => float s1;
Std.atoi(me.arg(4)) => int reps;
Std.atof(me.arg(5)) => float q0; Std.atof(me.arg(6)) => float q1;
Std.atof(me.arg(7)) => float a0; Std.atof(me.arg(8)) => float a1;
Std.atof(me.arg(9)) => float p0; Std.atof(me.arg(10)) => float p1;
N::samp => lisa.duration; 1 => lisa.record; N::samp => now; 0 => lisa.record;
1 => lisa.maxVoices; 0 => int v;
0::samp => dur pos;
while (pos < N::samp) {
  pos / (N::samp) => float t;
  (s0 + (s1 - s0) * t)::ms => dur sl;
  q0 + (q1 - q0) * t => float q;
  a0 + (a1 - a0) * t => float adv;
  p0 + (p1 - p0) * t => float pf;
  sl => dur d;
  for (0 => int k; k < reps; k++) {
    lisa.playPos(v, pos);
    lisa.rate(v, Math.pow(sl / d, pf));
    lisa.rampUp(v, 1::ms);
    lisa.play(v, 1);
    d - 1::ms => now;
    lisa.rampDown(v, 1::ms);
    1::ms => now;
    d * q => d;
    if (d < 2::ms) 2::ms => d;
  }
  pos + sl * adv => pos;
}` }),

  // ======================= Kyma-style =======================
  morph: csoundOp({ lang: 'Kyma', label: 'Tau morph A→B', needsB: true,
    desc: "Kyma's signature: time-align two sounds, then morph pitch and timbre from Sound A into Sound B independently. Needs Sound B.",
    params: [
      { k: 'amp', label: 'Timbre (amplitude) morph', min: 0, max: 1, step: 0.01, def: 0, ramp: true, def2: 1 },
      { k: 'frq', label: 'Pitch (frequency) morph', min: 0, max: 1, step: 0.01, def: 0, ramp: true, def2: 1 },
      { k: 'len', label: 'Length ×', min: 0.25, max: 8, step: 0.05, def: 1 },
    ],
    outDur: (d, p, ctx) => Math.max(d, ctx.durB) * p.len, dur: null,
    orc: (p, ctx) => `
instr 1
 iLA = ftlen(giA) / sr
 iLB = ftlen(giB) / sr
 ${kl('kamp', p, 'amp')}
 ${kl('kfrq', p, 'frq')}
 ktA line 0, p3, iLA
 ktB line 0, p3, iLB
 aA mincer a(ktA), 1, 1, giA, 0, 2048
 aB mincer a(ktB), 1, 1, giB, 0, 2048
 fa pvsanal aA, 2048, 512, 2048, 1
 fb pvsanal aB, 2048, 512, 2048, 1
 fm pvsmorph fa, fb, kamp, kfrq
 a1 pvsynth fm
 out a1
endin` }),

  cross: csoundOp({ lang: 'Kyma', label: 'Cross filter', needsB: true,
    desc: "Kyma-style cross filtering: Sound A plays through the changing spectral envelope of Sound B (B loops if shorter). Needs Sound B.",
    params: [
      { k: 'depth', label: 'Depth', min: 0, max: 1, step: 0.01, def: 1, ramp: true },
      { k: 'form', label: 'Envelope detail (coefficients)', min: 10, max: 200, step: 1, def: 80 },
      { k: 'mix', label: 'Original sound mix', min: 0, max: 1, step: 0.01, def: 0, ramp: true },
    ],
    orc: p => `
instr 1
 ${kl('kdep', p, 'depth')}
 ${kl('kmix', p, 'mix')}
 ain diskin2 "in.wav", 1
 aB diskin2 "b.wav", 1, 0, 1
 fa pvsanal ain, 2048, 512, 2048, 1
 fb pvsanal aB, 2048, 512, 2048, 1
 fv pvsvoc fa, fb, kdep, 1, ${p.form}
 a1 pvsynth fv
 out a1 * (1 - kmix) + ain * kmix
endin` }),

  resynth: csoundOp({ lang: 'Kyma', label: 'Spectral resynth',
    desc: 'Kyma-style resynthesis with time, pitch and formants as three separate controls. For example, change the voice size without changing the melody.',
    params: [
      { k: 'time', label: 'Length ×', min: 0.25, max: 8, step: 0.05, def: 1 },
      { k: 'pitch', label: 'Pitch (semitones)', min: -24, max: 24, step: 0.1, def: 0, ramp: true },
      { k: 'form', label: 'Formants (semitones)', min: -24, max: 24, step: 0.1, def: 0, ramp: true },
    ],
    outDur: (d, p) => d * p.time, dur: (d, p) => d * p.time,
    orc: p => `
instr 1
 iLA = ftlen(giA) / sr
 ${kl('kp', p, 'pitch')}
 ${kl('kf', p, 'form')}
 kt line 0, p3, iLA
 a0 mincer a(kt), 1, 1, giA, 0, 2048
 f1 pvsanal a0, 2048, 512, 2048, 1
 f2 pvscale f1, semitone(kp), 1
 f3 pvswarp f2, semitone(kf), 0
 a1 pvsynth f3
 out a1
endin` }),
};

export const LANGS = ['CDP', 'Csound', 'SuperCollider', 'ChucK', 'Kyma'];
for (const o of Object.values(OPS)) { o.domain = o.domain || 'wav'; o.group = o.group || o.lang; }

export function newStep(op) {
  const s = { op, p: {} };
  for (const d of OPS[op].params) { s.p[d.k] = d.def; if (d.def2 != null) s.p[d.k + '2'] = d.def2; }
  return s;
}

// ---- Recipe text: the tiny "language" ----
// repeat mult=3 cycles=2 | stretch factor=2>8 | lisa dens=4>30
export function toRecipe(steps) {
  return steps.map(s => {
    const parts = [s.op];
    for (const d of OPS[s.op].params) {
      const v = s.p[d.k], v2 = s.p[d.k + '2'];
      parts.push(`${d.k}=${v}${v2 != null ? '>' + v2 : ''}`);
    }
    return parts.join(' ');
  }).join(' | ');
}

export function parseRecipe(text) {
  const steps = [];
  for (const chunk of text.split(/\||\n/).map(t => t.trim()).filter(Boolean)) {
    const [op, ...kv] = chunk.split(/\s+/);
    if (!OPS[op]) throw new Error(`Unknown process "${op}"`);
    const s = newStep(op);
    for (const d of OPS[op].params) delete s.p[d.k + '2'];
    for (const t of kv) {
      const [k, val] = t.split('=');
      const d = OPS[op].params.find(x => x.k === k);
      if (!d || val == null) throw new Error(`"${t}" isn't a setting of ${op}`);
      if (d.type === 'text') { s.p[k] = val; continue; }
      const [a, b] = val.split('>').map(Number);
      if (!isFinite(a) || (b != null && !isFinite(b))) throw new Error(`Bad number in "${t}"`);
      s.p[k] = clamp(a, d); if (b != null && d.ramp) s.p[k + '2'] = clamp(b, d);
    }
    OPS[op].fix && OPS[op].fix(s.p);
    steps.push(s);
  }
  return steps;
}

export const clamp = (v, d) => Math.min(d.max, Math.max(d.min, v));
