/**
 * Extracts a crisp JPEG frame thumbnail from a user-selected video file in the browser
 * so the server can embed real video thumbnails inside the vector PDF report.
 */
export async function extractVideoThumbnail(file: File): Promise<Blob | null> {
  if (!file.type.startsWith('video/')) return null;

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    let settled = false;

    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
      resolve(blob);
    };

    const timeout = window.setTimeout(() => finish(null), 5000);

    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    video.onloadedmetadata = () => {
      const seekTime = Number.isFinite(video.duration) && video.duration > 1 ? 0.8 : 0.1;
      try {
        video.currentTime = seekTime;
      } catch {
        window.clearTimeout(timeout);
        finish(null);
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      try {
        const w = video.videoWidth || 640;
        const h = video.videoHeight || 360;
        const maxW = 800;
        const scale = w > maxW ? maxW / w : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => finish(blob), 'image/jpeg', 0.82);
      } catch {
        finish(null);
      }
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      finish(null);
    };

    video.src = url;
  });
}
