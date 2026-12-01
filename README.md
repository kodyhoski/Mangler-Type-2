# Transform Lab: CDP, Csound, SuperCollider, ChucK and Kyma on iPhone

A phone web app that runs real CDP, Csound and ChucK engines on the phone (compiled to WebAssembly).
Load a sound, chain processes from any of the five languages, render, then Save/Share the WAV to Files or GarageBand.

## Processes
| Language | Process | Unique idea it brings |
|---|---|---|
| CDP | Repeat, Reverse, Omit, Interpolate, Shuffle, Average | Waveset (wavecycle) surgery |
| CDP | Stretch, Blur | Phase-vocoder time stretch and spectral smearing |
| Csound | Partikkel cloud | Csound's all-in-one granular engine |
| Csound | FOF voice | Formant-wave grains singing the sound's pitch, with vowel morphing |
| Csound | Scanned string | The sound excites a simulated mass-spring string |
| SuperCollider | Gendy | Xenakis dynamic stochastic synthesis |
| SuperCollider | Pattern slicer | Pseq/Prand re-sequencing with stutters and reversals |
| ChucK | LiSa clouds | Multi-voice live sampler: random spots, speeds and directions |
| ChucK | Strongly-timed stutter | Sample-accurate rolls that speed up or slow down |
| Kyma-style | Tau morph A→B | Time-aligned morph of timbre and pitch, separately (needs Sound B) |
| Kyma-style | Cross filter | A played through B's moving spectral envelope (needs Sound B) |
| Kyma-style | Spectral resynth | Time, pitch and formants as independent controls |

- Tap a step's title to fold it. Only the newest step stays open.
- **Glide** on a slider sweeps that setting from a start value to an end value over the render.
- **Recipe text** is the whole chain as one line, e.g.
  `repeat mult=2>5 | partikkel len=2 dens=20>120 | lisa len=1.5 | morph amp=0>1 frq=0>1`
  Edit it and tap **Apply text**, or copy it to save a chain. `a>b` means glide from a to b.
- **Use as source** feeds a result back in, so you can re-process it.

## Put it on your phone (GitHub Pages, no command line)
If you already set up the first version: in your repo, tap **Add file → Upload files**, drag in everything from this
folder (including the `wasm` folder), and commit. The replaced files overwrite the old ones. Then skip to step 4.

1. On github.com, create a new repository (for example `transform-lab`), set it to Public, and tick "Add a README".
2. Tap **Add file → Upload files**. Unzip this folder on your computer, then drag in **everything inside it**, including the folders. Commit.
3. Go to **Settings → Pages**. Under "Build and deployment", choose **Deploy from a branch**, branch `main`, folder `/ (root)`, then Save.
4. After a minute or two, open `https://YOUR-USERNAME.github.io/transform-lab/` in Safari on your iPhone.
5. Tap Share → **Add to Home Screen**. After one load it works offline.

The Csound engine is about 8 MB, so the first Csound step takes a few seconds to load. After that it's cached.
When you change files later, edit `sw.js` and bump `tl-v2` to `tl-v3` so the phone picks up the update.

## Testing on a computer
WebAssembly won't load from a double-clicked file. From this folder run `python3 -m http.server 8000`, then open http://localhost:8000.

## Limits
- Sounds are mixed down to mono, and Sound B is matched to Sound A's sample rate.
- Under about 30 s of source audio is comfortable on a phone. Long sounds combined with big stretches use a lot of memory.
