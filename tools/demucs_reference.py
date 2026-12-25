# Reference: official demucs apply_model (shifts=0, overlap 0.25, split) piano stem for the same 30 s.
import sys, numpy as np, torch, soundfile as sf
from demucs.pretrained import get_model
from demucs.apply import apply_model
m = get_model("htdemucs_6s"); m.eval()
wav, sr = sf.read(sys.argv[1], dtype="float32"); wav = torch.from_numpy(wav.T.copy())
ref = wav.mean(0); mean, std = ref.mean(), ref.std(); x = (wav - mean) / std
with torch.no_grad():
    out = apply_model(m, x[None], shifts=0, split=True, overlap=0.25, progress=False)[0]
piano = out[m.sources.index("piano")] * std + mean
sf.write(sys.argv[2], piano.numpy().T, sr, subtype="PCM_16")
print("ref written", piano.shape)
