// AgentGuard AI — in-browser model engines. Weights download once from Hugging Face into the
// browser cache; inference then runs locally on the visitor's GPU (WebLLM) or CPU (Transformers.js).
// No API key, no server, no Ollama.

export const MODELS = [
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B Instruct · WebGPU (WebLLM) · ~0.9 GB', backend: 'webllm' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B Instruct · WebGPU (WebLLM) · ~1.6 GB', backend: 'webllm' },
  { id: 'onnx-community/Qwen2.5-0.5B-Instruct', label: 'Qwen2.5 0.5B Instruct · CPU/WASM (Transformers.js) · ~0.5 GB, slow', backend: 'transformers' },
];

const WEBLLM_URL = 'https://esm.run/@mlc-ai/web-llm@0.2.89';
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

export const hasWebGPU = () => typeof navigator !== 'undefined' && !!navigator.gpu;

export async function loadEngine(modelId, onProgress = () => {}) {
  const spec = MODELS.find((m) => m.id === modelId) || MODELS[0];
  if (spec.backend === 'webllm') {
    if (!hasWebGPU()) throw new Error('WebGPU is not available in this browser. Choose the CPU/WASM model or use Chrome/Edge 113+.');
    const webllm = await import(/* @vite-ignore */ WEBLLM_URL);
    const engine = await webllm.CreateMLCEngine(spec.id, { initProgressCallback: (r) => onProgress(r.progress ?? 0, r.text || '') });
    return {
      name: spec.label,
      backend: 'webllm',
      async generate(messages) {
        const r = await engine.chat.completions.create({ messages, temperature: 0, max_tokens: 256 });
        return r.choices[0].message.content || '';
      },
    };
  }
  const tf = await import(/* @vite-ignore */ TRANSFORMERS_URL);
  const files = new Map();
  const generator = await tf.pipeline('text-generation', spec.id, {
    dtype: 'q4',
    device: hasWebGPU() ? 'webgpu' : 'wasm',
    progress_callback: (p) => {
      if (p.status === 'progress' && p.total) { files.set(p.file, [p.loaded, p.total]); let l = 0, t = 0; for (const [a, b] of files.values()) { l += a; t += b; } onProgress(t ? l / t : 0, `downloading ${p.file}`); }
      if (p.status === 'ready') onProgress(1, 'model ready');
    },
  });
  return {
    name: spec.label,
    backend: 'transformers',
    async generate(messages) {
      const out = await generator(messages, { max_new_tokens: 200, do_sample: false });
      const g = out[0].generated_text;
      return Array.isArray(g) ? g.at(-1).content : String(g);
    },
  };
}
