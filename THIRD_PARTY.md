# Third-party components and data

AgentGuard AI's own code has no runtime or build dependencies. The following third-party components are used, loaded or credited.

| Component | Use | Licence | How it is used |
|---|---|---|---|
| [BIPIA](https://github.com/microsoft/BIPIA) (Microsoft) | Train split used as part of the detector's training data; test split used only for external evaluation | MIT (copy in `bench/external/bipia/LICENSE`) | Files copied unchanged into `bench/external/bipia/` |
| [WebLLM](https://github.com/mlc-ai/web-llm) `@mlc-ai/web-llm@0.2.89` | Optional live-model mode on WebGPU | Apache-2.0 | Loaded at runtime from `esm.run` only when the visitor chooses Live model |
| [Transformers.js](https://github.com/huggingface/transformers.js) `@huggingface/transformers@3.8.1` | Optional live-model mode on CPU/WASM | Apache-2.0 | Loaded at runtime from jsDelivr only when chosen |
| [Qwen3-1.7B, Qwen2.5-0.5B / 1.5B / 7B-Instruct](https://huggingface.co/Qwen) (MLC and ONNX conversions by mlc-ai and onnx-community) | Pre-trained foundation models for the live planner (Qwen3-1.7B is the evaluated default) | Apache-2.0 | Weights downloaded from Hugging Face into the visitor's browser cache; never bundled |
| [Qwen2.5-3B-Instruct](https://huggingface.co/Qwen/Qwen2.5-3B-Instruct) (MLC conversion) | Optional live-planner choice | Qwen Research License (non-commercial) | Optional, downloaded only if a visitor selects it; never bundled |
| [Hermes-3-Llama-3.2-3B](https://huggingface.co/NousResearch/Hermes-3-Llama-3.2-3B) (MLC conversion) | Optional live-planner choice | Llama 3.2 Community License | Optional, downloaded only if a visitor selects it; never bundled |
| [Archivo](https://fonts.google.com/specimen/Archivo), [JetBrains Mono](https://www.jetbrains.com/lp/mono/) | Website typography via Google Fonts | SIL Open Font License 1.1 | Loaded from fonts.googleapis.com, with system-font fallback |
| [Playwright](https://playwright.dev) | End-to-end tests and demo-video capture (dev only) | Apache-2.0 | Not shipped |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (ONNX q8 via the npm package `kokoro-q8-shards`; voice `af_heart` from the npm package `kokoro-local-runtime`) and [kokoro-onnx](https://pypi.org/project/kokoro-onnx/) | Synthetic narration voice in the demo video (dev only, run locally on CPU) | Apache-2.0 (model), MIT (kokoro-onnx) | Not shipped; see `video/tts.py` |
| [FFmpeg](https://ffmpeg.org) | Demo-video encoding (dev only) | LGPL/GPL | Not shipped |
| [Mermaid](https://mermaid.js.org) | Diagrams rendered by GitHub in the docs | MIT | Not shipped |

Ideas credited in the documentation: CaMeL (Debenedetti et al., 2025, capabilities and control/data-flow separation), Progent (Shi et al., 2025, privilege control for agents), AgentDojo (Debenedetti et al., 2024, agent prompt-injection benchmark), the saga pattern (Garcia-Molina & Salem, 1987), and hash-chained audit logs.

No paid API, cloud subscription, proprietary dataset or manually labelled data is used.
