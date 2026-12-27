"""Orientation-aware FFmpeg 4K upscaler and video enhancement helper."""

from __future__ import annotations

import json
import logging
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger(__name__)

DEFAULT_LONG_EDGE = 3840
DEFAULT_SHORT_EDGE = 2160
DEFAULT_PRESET = "faster"
DEFAULT_CRF = 18
DURATION_TOLERANCE_SECONDS = 2.5

ALLOWED_PRESETS = {
    "ultrafast",
    "superfast",
    "veryfast",
    "faster",
    "fast",
    "medium",
    "slow",
    "slower",
    "veryslow",
}


@dataclass(frozen=True)
class VideoProbe:
    """Video stream metadata returned by ffprobe."""

    width: int
    height: int
    rotation: int
    has_audio: bool
    duration_seconds: float | None
    sample_aspect_ratio: tuple[int, int] = (1, 1)

    @property
    def display_width(self) -> int:
        sar_num, sar_den = self.sample_aspect_ratio
        scaled_w = round(self.width * (sar_num / sar_den)) if sar_num > 0 and sar_den > 0 else self.width
        return self.height if abs(self.rotation) % 180 == 90 else scaled_w

    @property
    def display_height(self) -> int:
        sar_num, sar_den = self.sample_aspect_ratio
        scaled_w = round(self.width * (sar_num / sar_den)) if sar_num > 0 and sar_den > 0 else self.width
        return scaled_w if abs(self.rotation) % 180 == 90 else self.height


@dataclass(frozen=True)
class UpscaleResult:
    """Outcome of running upscale_video_to_4k."""

    output_path: Path
    upscaled: bool
    source_width: int
    source_height: int
    output_width: int
    output_height: int
    skipped_reason: str | None = None

    @property
    def source_resolution(self) -> str:
        return f"{self.source_width}x{self.source_height}"

    @property
    def output_resolution(self) -> str:
        return f"{self.output_width}x{self.output_height}"


def _round_even(value: float) -> int:
    return max(2, int(round(value / 2.0)) * 2)


def _parse_sar(raw_sar: str | None) -> tuple[int, int]:
    if not raw_sar or raw_sar in {"N/A", "0:1", "1:1"}:
        return (1, 1)
    parts = raw_sar.split(":")
    if len(parts) != 2:
        return (1, 1)
    try:
        num = int(parts[0])
        den = int(parts[1])
    except ValueError:
        return (1, 1)
    if num <= 0 or den <= 0:
        return (1, 1)
    return (num, den)


def _extract_rotation(stream: dict) -> int:
    tags = stream.get("tags") or {}
    raw_rotate = tags.get("rotate")
    if raw_rotate is not None:
        try:
            return int(round(float(raw_rotate)))
        except (TypeError, ValueError):
            pass

    for side_data in stream.get("side_data_list") or []:
        if not isinstance(side_data, dict):
            continue
        if "rotation" in side_data:
            try:
                return int(round(float(side_data["rotation"])))
            except (TypeError, ValueError):
                pass
    return 0


def is_already_4k(
    width: int,
    height: int,
    *,
    long_edge: int = DEFAULT_LONG_EDGE,
    short_edge: int = DEFAULT_SHORT_EDGE,
) -> bool:
    """Return True when video already meets 4K UHD bounds for its orientation."""
    return max(width, height) >= long_edge or min(width, height) >= short_edge


def compute_4k_dimensions(
    width: int,
    height: int,
    *,
    long_edge: int = DEFAULT_LONG_EDGE,
    short_edge: int = DEFAULT_SHORT_EDGE,
) -> tuple[int, int]:
    """Compute aspect-preserving even 4K UHD dimensions for landscape, portrait, or square video."""
    if width <= 0 or height <= 0:
        raise ValueError(f"Invalid video dimensions: {width}x{height}")

    if width > height:
        box_w, box_h = long_edge, short_edge
    elif height > width:
        box_w, box_h = short_edge, long_edge
    else:
        box_w, box_h = short_edge, short_edge

    scale = min(box_w / width, box_h / height)
    target_w = _round_even(width * scale)
    target_h = _round_even(height * scale)
    return target_w, target_h


def _require_binary(name: str) -> str:
    resolved = shutil.which(name)
    if not resolved:
        raise RuntimeError(
            f"Required binary '{name}' was not found on PATH. "
            "Install FFmpeg (e.g. 'sudo apt-get install -y ffmpeg')."
        )
    return resolved


def detect_cas_filter(ffmpeg_bin: str = "ffmpeg") -> bool:
    """Check whether the installed FFmpeg build includes the 'cas' sharpening filter."""
    try:
        proc = subprocess.run(
            [ffmpeg_bin, "-hide_banner", "-filters"],
            capture_output=True,
            text=True,
            check=False,
            timeout=15,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    if proc.returncode != 0:
        return False
    for line in proc.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[1] == "cas":
            return True
    return False


def probe_video(video_path: Path, *, ffprobe_bin: str | None = None) -> VideoProbe:
    """Inspect a video file using ffprobe and return its stream properties."""
    binary = ffprobe_bin or _require_binary("ffprobe")
    proc = subprocess.run(
        [
            binary,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(video_path),
        ],
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    if proc.returncode != 0:
        stderr = proc.stderr.strip() or "unknown ffprobe error"
        raise RuntimeError(f"ffprobe failed for '{video_path.name}': {stderr}")

    data = json.loads(proc.stdout or "{}")
    streams = data.get("streams") or []
    video_stream = None
    has_audio = False

    for stream in streams:
        if not isinstance(stream, dict):
            continue
        codec_type = stream.get("codec_type")
        if codec_type == "audio":
            has_audio = True
        elif codec_type == "video" and video_stream is None:
            disposition = stream.get("disposition") or {}
            if disposition.get("attached_pic") == 1:
                continue
            video_stream = stream

    if video_stream is None:
        raise RuntimeError(f"No video stream found in '{video_path.name}'.")

    width = int(video_stream.get("width") or 0)
    height = int(video_stream.get("height") or 0)
    if width <= 0 or height <= 0:
        raise RuntimeError(f"Invalid video dimensions in '{video_path.name}': {width}x{height}")

    duration_raw = (data.get("format") or {}).get("duration") or video_stream.get("duration")
    duration: float | None = None
    if duration_raw is not None:
        try:
            parsed_duration = float(duration_raw)
            if parsed_duration >= 0:
                duration = parsed_duration
        except (TypeError, ValueError):
            duration = None

    return VideoProbe(
        width=width,
        height=height,
        rotation=_extract_rotation(video_stream),
        has_audio=has_audio,
        duration_seconds=duration,
        sample_aspect_ratio=_parse_sar(video_stream.get("sample_aspect_ratio")),
    )


def build_ffmpeg_command(
    input_path: Path,
    output_path: Path,
    *,
    target_width: int,
    target_height: int,
    has_audio: bool,
    preset: str = DEFAULT_PRESET,
    crf: int = DEFAULT_CRF,
    use_cas: bool = False,
    ffmpeg_bin: str = "ffmpeg",
) -> list[str]:
    """Construct an FFmpeg command that denoises, upscales to 4K, sharpens, and encodes."""
    safe_preset = preset.strip().lower()
    if safe_preset not in ALLOWED_PRESETS:
        raise ValueError(f"Invalid FFmpeg preset '{preset}'. Allowed: {sorted(ALLOWED_PRESETS)}")
    if not 0 <= crf <= 51:
        raise ValueError(f"Invalid FFmpeg CRF {crf}. Expected 0..51.")

    sharpen_filter = "cas=strength=0.35" if use_cas else "unsharp=5:5:0.5:3:3:0.0"
    vf = (
        f"hqdn3d=1.5:1.5:6:6,"
        f"scale={target_width}:{target_height}:flags=lanczos+accurate_rnd+full_chroma_int,"
        f"{sharpen_filter},"
        f"eq=contrast=1.03:saturation=1.05,"
        f"setsar=1"
    )

    ext = output_path.suffix.lower()
    cmd = [
        ffmpeg_bin,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-i",
        str(input_path),
        "-map",
        "0:v:0",
    ]
    if has_audio:
        cmd.extend(["-map", "0:a:0?"])

    cmd.extend(["-vf", vf])

    if ext == ".webm":
        cmd.extend(
            [
                "-c:v",
                "libvpx-vp9",
                "-crf",
                str(crf),
                "-b:v",
                "0",
                "-row-mt",
                "1",
                "-pix_fmt",
                "yuv420p",
            ]
        )
        if has_audio:
            cmd.extend(["-c:a", "libopus", "-b:a", "128k"])
        else:
            cmd.append("-an")
    else:
        cmd.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                safe_preset,
                "-crf",
                str(crf),
                "-pix_fmt",
                "yuv420p",
            ]
        )
        if ext in {".mp4", ".m4v", ".mov"}:
            cmd.extend(["-movflags", "+faststart"])
        if has_audio:
            cmd.extend(["-c:a", "aac", "-b:a", "192k"])
        else:
            cmd.append("-an")

    cmd.append(str(output_path))
    return cmd


def upscale_video_to_4k(
    input_path: Path,
    output_path: Path,
    *,
    preset: str = DEFAULT_PRESET,
    crf: int = DEFAULT_CRF,
    long_edge: int = DEFAULT_LONG_EDGE,
    short_edge: int = DEFAULT_SHORT_EDGE,
    timeout_seconds: int = 2400,
) -> UpscaleResult:
    """Upscale and enhance a local video file to 4K UHD using FFmpeg.

    Skips re-encoding if the input video already meets 4K bounds for its orientation.
    Verifies the encoded output file with ffprobe before returning success.
    """
    if not input_path.exists():
        raise FileNotFoundError(f"Input video not found: {input_path}")

    ffmpeg_bin = _require_binary("ffmpeg")
    ffprobe_bin = _require_binary("ffprobe")
    src = probe_video(input_path, ffprobe_bin=ffprobe_bin)
    disp_w, disp_h = src.display_width, src.display_height

    if is_already_4k(disp_w, disp_h, long_edge=long_edge, short_edge=short_edge):
        logger.info(
            "Skipping 4K upscale for '%s': already %dx%d.",
            input_path.name,
            disp_w,
            disp_h,
        )
        return UpscaleResult(
            output_path=input_path,
            upscaled=False,
            source_width=disp_w,
            source_height=disp_h,
            output_width=disp_w,
            output_height=disp_h,
            skipped_reason="already_4k",
        )

    target_w, target_h = compute_4k_dimensions(
        disp_w, disp_h, long_edge=long_edge, short_edge=short_edge
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    use_cas = detect_cas_filter(ffmpeg_bin)
    cmd = build_ffmpeg_command(
        input_path,
        output_path,
        target_width=target_w,
        target_height=target_h,
        has_audio=src.has_audio,
        preset=preset,
        crf=crf,
        use_cas=use_cas,
        ffmpeg_bin=ffmpeg_bin,
    )

    logger.info(
        "Upscaling '%s' from %dx%d to %dx%d with FFmpeg (preset=%s, crf=%d, sharpen=%s)...",
        input_path.name,
        disp_w,
        disp_h,
        target_w,
        target_h,
        preset,
        crf,
        "cas" if use_cas else "unsharp",
    )
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            check=False,
            timeout=timeout_seconds,
        )
        if proc.returncode != 0:
            stderr = proc.stderr.strip() or f"FFmpeg exited with code {proc.returncode}"
            raise RuntimeError(f"FFmpeg 4K upscale failed for '{input_path.name}': {stderr}")

        if not output_path.exists() or output_path.stat().st_size == 0:
            raise RuntimeError(f"FFmpeg produced an empty output file for '{input_path.name}'.")

        out = probe_video(output_path, ffprobe_bin=ffprobe_bin)
        if out.display_width != target_w or out.display_height != target_h:
            raise RuntimeError(
                f"Upscaled output resolution mismatch for '{input_path.name}': "
                f"expected {target_w}x{target_h}, got {out.display_width}x{out.display_height}."
            )
        if (
            src.duration_seconds is not None
            and out.duration_seconds is not None
            and src.duration_seconds > 0
            and abs(src.duration_seconds - out.duration_seconds) > DURATION_TOLERANCE_SECONDS
        ):
            raise RuntimeError(
                f"Upscaled output duration mismatch for '{input_path.name}': "
                f"input={src.duration_seconds:.2f}s, output={out.duration_seconds:.2f}s."
            )
    except Exception:
        if output_path.exists():
            output_path.unlink()
        raise

    logger.info(
        "4K upscale complete: '%s' (%dx%d, %.1f MB)",
        output_path.name,
        out.display_width,
        out.display_height,
        output_path.stat().st_size / (1024 * 1024),
    )
    return UpscaleResult(
        output_path=output_path,
        upscaled=True,
        source_width=disp_w,
        source_height=disp_h,
        output_width=out.display_width,
        output_height=out.display_height,
    )
