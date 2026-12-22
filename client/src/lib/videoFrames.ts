export interface ExtractedVideoFrame {
  dataUrl: string;
  mimeType: string;
  timestampSec: number;
  width: number;
  height: number;
}

/**
 * Extracts evenly spaced representative frames from a browser-playable video File
 * using an HTML5 <video> element and offscreen <canvas>.
 */
export async function extractRepresentativeFrames(
  file: File,
  maxFrames = 6,
  maxWidth = 768
): Promise<{ durationSec: number; frames: ExtractedVideoFrame[] }> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Timed out loading video metadata.')), 12000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Your browser could not decode this video format. Try MP4 (H.264) or WebM.'));
      };
    });

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('Could not determine video duration from this file.');
    }
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error('No decodable video track found in this file.');
    }

    const scale = Math.min(1, maxWidth / video.videoWidth);
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable in this browser.');
    }

    const frameCount = Math.min(maxFrames, Math.max(1, Math.ceil(duration / 2)));
    const timestamps: number[] = [];
    for (let i = 0; i < frameCount; i += 1) {
      const ratio = frameCount === 1 ? 0.5 : (i + 0.5) / frameCount;
      timestamps.push(Math.min(duration - 0.05, Math.max(0.05, duration * ratio)));
    }

    const frames: ExtractedVideoFrame[] = [];
    for (const ts of timestamps) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error(`Timed out seeking to ${ts.toFixed(1)}s.`)), 8000);
        const onSeeked = () => {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = ts;
      });
      ctx.drawImage(video, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      frames.push({
        dataUrl,
        mimeType: 'image/jpeg',
        timestampSec: ts,
        width,
        height,
      });
    }

    return { durationSec: duration, frames };
  } finally {
    video.src = '';
    URL.revokeObjectURL(objectUrl);
  }
}
