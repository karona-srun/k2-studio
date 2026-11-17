"""Separate the accompaniment with Demucs; never use stereo cancellation."""
import argparse
import os
import subprocess
import tempfile
from pathlib import Path


def run(args):
    subprocess.run(args, check=True)


def _pick_device():
    """Pick the best available compute device: MPS > CPU."""
    import torch
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--ffmpeg", required=True)
    args = parser.parse_args()
    try:
        import numpy as np
        import certifi
        import soundfile as sf
        import torch
        from demucs.apply import apply_model
        from demucs.pretrained import get_model
    except ImportError as error:
        raise RuntimeError("Vocal separator is not installed in this application runtime.") from error

    os.environ.setdefault("SSL_CERT_FILE", certifi.where())

    device = _pick_device()
    # On CPU let PyTorch use all physical threads; MPS manages its own threading.
    if device == "cpu":
        torch.set_num_threads(torch.get_num_threads())

    import json

    def report(stage: str, pct: float) -> None:
        """Emit a JSON progress line to stdout for the Electron backend to relay."""
        print(json.dumps({"stage": stage, "pct": round(pct, 3)}), flush=True)

    report("loading", 0.0)
    print(f"[dai-dubber] Using device: {device}", flush=True)

    model = get_model("htdemucs")
    model.to(device).eval()
    report("loading", 1.0)

    with tempfile.TemporaryDirectory(prefix="dai-separation-") as folder:
        audio = Path(folder) / "input.wav"
        instrumental = Path(folder) / "instrumental.wav"
        report("extracting", 0.0)
        run([args.ffmpeg, "-v", "error", "-y", "-i", args.input, "-vn", "-ac", "2", "-ar", str(model.samplerate), str(audio)])
        report("extracting", 1.0)
        samples, rate = sf.read(audio, dtype="float32", always_2d=True)
        waveform = torch.from_numpy(samples.T.copy())
        reference = waveform.mean(0)
        mean, std = reference.mean(), reference.std()
        if not torch.isfinite(std) or std < 1e-8:
            accompaniment = waveform
            report("separating", 1.0)
        else:
            normalized = (waveform - mean) / std

            # Wrap apply_model with a tqdm-compatible progress callback so we
            # can relay per-chunk progress to the Electron frontend.
            from tqdm import tqdm as _tqdm_cls

            _total_chunks: list[int] = [0]
            _done_chunks: list[int] = [0]

            class _TrackingTqdm(_tqdm_cls):  # type: ignore[misc]
                def __init__(self, *a, **kw):
                    super().__init__(*a, **kw)
                    if self.total:
                        _total_chunks[0] = self.total

                def update(self, n=1):
                    super().update(n)
                    if _total_chunks[0] > 0:
                        _done_chunks[0] = min(self.n, _total_chunks[0])
                        pct = _done_chunks[0] / _total_chunks[0]
                        report("separating", pct)

            import demucs.apply as _apply_mod
            # Demucs imports the tqdm module and calls tqdm.tqdm(...).
            # Preserve that module; replace only its progress-bar class.
            _orig_tqdm = _apply_mod.tqdm.tqdm
            _apply_mod.tqdm.tqdm = _TrackingTqdm  # type: ignore[attr-defined]
            try:
                with torch.inference_mode():
                    # shifts=0: skip the random-shift ensemble — faster with negligible
                    # quality difference for speech/vocal removal use-cases.
                    # overlap=0.1: minimal overlap is sufficient for htdemucs.
                    sources = apply_model(
                        model,
                        normalized[None],
                        device=device,
                        shifts=0,
                        split=True,
                        overlap=0.1,
                        progress=True,
                    )[0]
            finally:
                _apply_mod.tqdm.tqdm = _orig_tqdm  # type: ignore[attr-defined]

            # Sum predicted instruments; subtracting vocals from the original
            # would retain more vocal leakage and separation residuals.
            indices = [i for i, name in enumerate(model.sources) if name != "vocals"]
            # Move result back to CPU for numpy conversion
            accompaniment = sources[indices].sum(0).cpu() * std.cpu() + mean.cpu() * (len(indices) / len(model.sources))
            report("separating", 1.0)
        result = accompaniment.numpy().T
        peak = float(np.max(np.abs(result)))
        if peak > 0.98:
            result *= 0.98 / peak
        sf.write(instrumental, result, rate, subtype="PCM_24")
        report("muxing", 0.0)
        # Copy the video stream directly — no re-encode needed since only audio changes.
        run([args.ffmpeg, "-v", "error", "-y", "-i", args.input, "-i", str(instrumental),
             "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
             "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", args.output])
        report("muxing", 1.0)


if __name__ == "__main__":
    main()
