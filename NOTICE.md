# Engines and third-party software

Everything in `wasm/` is a real language engine compiled to WebAssembly (WASI) and run on your phone by
`tinywasi.js`. All app code (`index.html`, `app.js`, `ops.js`, `worker.js`, `tinywasi.js`, `sw.js`) is original.

| File | What it is | License | Source / changes |
|---|---|---|---|
| `distort.wasm`, `pvoc.wasm`, `blur.wasm`, `stretch.wasm` | Composers Desktop Project (CDP) release 8 | LGPL-2.1 | github.com/ComposersDesktop/CDP8 @ 28bc42c7, with small portability fixes in `cdp-source/` (output checked sample-identical to the native build) |
| `csound.wasm` | Csound 7.0.0 command-line engine (`csound-cli.wasm`) | LGPL-2.1 | Unmodified, from the npm package `@csound/wasm-bin` 7.0.0 (github.com/csound/csound) |
| `chuck.wasm` | ChucK VM with a small offline host | ChucK's license (MIT/GPL dual) | github.com/ccrma/chuck, commit in `chuck-source/COMMIT.txt`. Portability patch, host and build script in `chuck-source/` |

**SuperCollider:** Gendy runs through Csound's `gendy` opcode, which is a port of SuperCollider's Gendy1.
The pattern slicer is SuperCollider's Pseq/Prand idea written in Csound. The SuperCollider server itself isn't included.

**Kyma:** Kyma is closed hardware and software, so these are Kyma-style processes (Tau-style morph,
cross filter, spectral resynthesis) built from Csound's phase-vocoder opcodes.

Personal-use build. If this is ever sold, check the licenses above first.
