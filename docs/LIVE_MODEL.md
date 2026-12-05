# Live-model testing

`live-test.html` runs a real language model in the browser (WebLLM on WebGPU, or Transformers.js on WASM). It sends 6 scenarios × 2 configurations (no guard, and AgentGuard without the detector signal) through the same pipeline as the console, using `scripts/livetest.js`. All results, transcripts and decisions appear on the page and in `window.__lt`.

These runs are **separate from AgentGuard-Bench**. Their outcomes depend on the model, the device, the browser and the model's sampling, so they are reported as observations, never as benchmark figures.

Observed runs are recorded in `bench/results/live/` with the model, backend, browser and date. The first two (Qwen2.5-0.5B and 1.5B on WebGPU, Dec 5, 2026) are summarised in the README under "Live-model observations".
