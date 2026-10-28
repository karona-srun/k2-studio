"""Separate the accompaniment with Demucs; never use stereo cancellation."""
import argparse
import os
import subprocess
import tempfile
from pathlib import Path


def run(args):
    subprocess.run(args, check=True)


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
        raise RuntimeError("Vocal separator is not installed. Run npm run setup:separation and restart the app.") from error

    os.environ.setdefault("SSL_CERT_FILE", certifi.where())
    torch.set_num_threads(min(4, torch.get_num_threads()))
    model = get_model("htdemucs")
    model.cpu().eval()
    with tempfile.TemporaryDirectory(prefix="dai-separation-") as folder:
        audio = Path(folder) / "input.wav"
        instrumental = Path(folder) / "instrumental.wav"
        run([args.ffmpeg, "-v", "error", "-y", "-i", args.input, "-vn", "-ac", "2", "-ar", str(model.samplerate), str(audio)])
        samples, rate = sf.read(audio, dtype="float32", always_2d=True)
        waveform = torch.from_numpy(samples.T.copy())
        reference = waveform.mean(0)
        mean, std = reference.mean(), reference.std()
        if not torch.isfinite(std) or std < 1e-8:
            accompaniment = waveform
        else:
            normalized = (waveform - mean) / std
            with torch.inference_mode():
                sources = apply_model(model, normalized[None], device="cpu", shifts=1, split=True, overlap=0.25, progress=True)[0]
            # Sum predicted instruments; subtracting vocals from the original
            # would retain more vocal leakage and separation residuals.
            indices = [i for i, name in enumerate(model.sources) if name != "vocals"]
            accompaniment = sources[indices].sum(0) * std + mean * (len(indices) / len(model.sources))
        result = accompaniment.numpy().T
        peak = float(np.max(np.abs(result)))
        if peak > 0.98:
            result *= 0.98 / peak
        sf.write(instrumental, result, rate, subtype="PCM_24")
        run([args.ffmpeg, "-v", "error", "-y", "-i", args.input, "-i", str(instrumental),
             "-map", "0:v:0", "-map", "1:a:0", "-c:v", "libx264", "-preset", "fast", "-crf", "18",
             "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", args.output])


if __name__ == "__main__":
    main()
