# Export Demucs htdemucs_6s's neural core (no STFT/iSTFT inside) to ONNX, from the official pip package.
# The STFT and iSTFT run outside the model (in Lento's JS), because torch's stft/istft do not export to ONNX.
import inspect, re, sys, textwrap, types
from fractions import Fraction
import torch
from torch.nn import functional as F
import demucs.htdemucs as H
from demucs.pretrained import get_model

out_path = sys.argv[1]
torch.backends.mha.set_fastpath_enabled(False)  # the fused attention op has no ONNX export
src = textwrap.dedent(inspect.getsource(H.HTDemucs.forward))
src = src.replace("def forward(self, mix):", "def core_forward(self, mix, mag):")
src = src.replace("z = self._spec(mix)", "pass")
src = src.replace("mag = self._magnitude(z).to(mix.device)", "pass")
a = src.index("    # to cpu as mps")
b = src.index("    if self.use_train_segment:\n        if self.training:\n            xt = xt.view")
src = src[:a] + src[b:]
src = src.replace("    x = xt + x\n", "    return x, xt\n")
src = src[: src.index("    return x, xt\n") + len("    return x, xt\n")]
ns = dict(H.__dict__); ns.update(F=F, Fraction=Fraction, torch=torch)
exec(src, ns)

bag = get_model("htdemucs_6s")
core = bag.models[0] if hasattr(bag, "models") else bag
core.eval()
print("sources", core.sources, "segment", float(core.segment), "sr", core.samplerate)

class Core(torch.nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, mix, mag): return ns["core_forward"](s.m, mix, mag)

L = int(core.segment * core.samplerate)
torch.manual_seed(0)
mix = torch.randn(1, 2, L) * 0.1
with torch.no_grad():
    z = core._spec(mix); mag = core._magnitude(z)
    xs, xt = Core(core)(mix, mag)
    # check the split reproduces the full model exactly
    full = core(mix)
    rebuilt = xt + core._ispec(core._mask(z, xs), L)
    print("split max abs diff vs full model:", float((full - rebuilt).abs().max()), "full max", float(full.abs().max()))
    print("mag", tuple(mag.shape), "x", tuple(xs.shape), "xt", tuple(xt.shape))
    torch.onnx.export(Core(core), (mix, mag), out_path, input_names=["mix", "mag"], output_names=["x", "xt"],
                      opset_version=17, do_constant_folding=True, dynamo=False)
print("exported", out_path)
