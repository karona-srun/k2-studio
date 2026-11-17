"""Run with .venv-separation/bin/python tests/separation-progress.test.py."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np
import torch
import demucs.apply
import demucs.pretrained
import soundfile

spec = importlib.util.spec_from_file_location(
    "separator", Path(__file__).resolve().parents[1] / "electron/python/separate_vocals.py"
)
separator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(separator)


class TinyModel(torch.nn.Module):
    samplerate = 16
    segment = 1
    sources = ["drums", "bass", "other", "vocals"]

    def forward(self, audio):
        return audio[:, None].repeat(1, len(self.sources), 1, 1) / len(self.sources)


class SeparationProgressTest(unittest.TestCase):
    def run_separator(self, fail=False):
        original_module = demucs.apply.tqdm
        original_class = original_module.tqdm
        output = io.StringIO()
        real_apply = demucs.apply.apply_model

        def apply(*args, **kwargs):
            if fail:
                # Exercise the exact module.class call used by Demucs before failing.
                list(demucs.apply.tqdm.tqdm([1], disable=True))
                raise RuntimeError("model failed")
            return real_apply(*args, **kwargs)

        samples = np.random.default_rng(42).normal(size=(64, 2)).astype("float32")
        with patch("sys.argv", ["separator", "--input", "input.mp4", "--output", "out.mp4", "--ffmpeg", "ffmpeg"]), \
                patch.object(separator, "_pick_device", return_value="cpu"), \
                patch.object(separator, "run"), \
                patch.object(demucs.pretrained, "get_model", return_value=TinyModel()), \
                patch.object(demucs.apply, "apply_model", side_effect=apply), \
                patch.object(soundfile, "read", return_value=(samples, 16)), \
                patch.object(soundfile, "write") as write, \
                contextlib.redirect_stdout(output), contextlib.redirect_stderr(io.StringIO()):
            try:
                if fail:
                    with self.assertRaisesRegex(RuntimeError, "model failed"):
                        separator.main()
                else:
                    separator.main()
                    result = write.call_args.args[1]
                    self.assertEqual(result.shape, samples.shape)
                    self.assertTrue(np.isfinite(result).all())
            finally:
                self.assertIs(demucs.apply.tqdm, original_module)
                self.assertIs(demucs.apply.tqdm.tqdm, original_class)
        return [json.loads(line) for line in output.getvalue().splitlines() if line.startswith("{")]

    def test_real_demucs_chunking_accepts_progress_wrapper(self):
        events = self.run_separator()
        self.assertIn({"stage": "separating", "pct": 1.0}, events)
        self.assertEqual(events[-1], {"stage": "muxing", "pct": 1.0})

    def test_restores_progress_class_when_model_fails(self):
        self.run_separator(fail=True)


if __name__ == "__main__":
    unittest.main()
