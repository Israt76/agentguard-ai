# AI assistance disclosure

This project was built during the Zyrelyx Global AI Hackathon 2026 development window (December 1–7, 2026) by Israt Jahan Aunika with substantial help from an AI coding assistant, **Claude (Anthropic)**. Commits it helped write carry a `Co-Authored-By: Claude` trailer.

The assistant helped with:
- reviewing the competition rules and related work (CaMeL, Progent, AgentDojo, BIPIA)
- designing and implementing the verifier, provenance ledger, recovery agent, audit chain, simulated tools, workflows and benchmark
- training the injection detector, running the benchmark and writing the unit and end-to-end tests
- building the website, writing the documentation and Devpost text, and recording the demo video. The video narration is a synthetic voice (Kokoro-82M, an open-weight text-to-speech model run locally), not a human recording

Every number in this repository and on the website was produced by running the committed code (`npm run bench`, `npm run train`) and is re-checked by the test suite and by the in-browser re-run button. None was written by hand. The project owner reviewed the design, the results and the submission, and is responsible for the entry.

At runtime, the optional live-model mode uses open-weight Qwen2.5 models that run locally in the visitor's browser. See [THIRD_PARTY.md](THIRD_PARTY.md).
