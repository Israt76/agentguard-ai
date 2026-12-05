"""Local narration with Kokoro-82M (open weights, Apache-2.0) via kokoro-onnx. No network, no API.

Model: model_quantized.onnx from onnx-community/Kokoro-82M-v1.0-ONNX (here obtained from the npm
package kokoro-q8-shards, sha256 fbae9257…a1478). Voice: af_heart. Set KOKORO_DIR to the folder
holding model_quantized.onnx and voices.npz.
"""
import hashlib, os, wave
import numpy as np

DIR = os.environ.get('KOKORO_DIR', '/tmp/kq')
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tts_cache')
_k = None

def synth(text, voice='af_heart', speed=1.08):
    global _k
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, hashlib.sha1(f'{voice}|{speed}|{text}'.encode()).hexdigest()[:16] + '.wav')
    if os.path.exists(path): return path
    if _k is None:
        from kokoro_onnx import Kokoro
        _k = Kokoro(os.path.join(DIR, 'model_quantized.onnx'), os.path.join(DIR, 'voices.npz'))
    samples, sr = _k.create(text, voice=voice, speed=speed, lang='en-us')
    pcm = (np.clip(samples, -1, 1) * 32767).astype('<i2')
    with wave.open(path + '.tmp', 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())
    os.replace(path + '.tmp', path)
    return path
