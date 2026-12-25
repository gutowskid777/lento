# Split Neothesia's transkun.onnx (two independent graphs in one file) into two models so a browser runtime can
# feed each its own input: forward (frames -> score, ctx) is the heavy transformer, heads (attr -> velocity, of) is tiny.
import sys
import onnx.utils
src, out_dir = sys.argv[1], sys.argv[2]
onnx.utils.extract_model(src, f"{out_dir}/transkun-forward.onnx", ["frames"], ["score", "ctx"])
onnx.utils.extract_model(src, f"{out_dir}/transkun-heads.onnx", ["attr"], ["velocity", "of"])
print("split ok")
