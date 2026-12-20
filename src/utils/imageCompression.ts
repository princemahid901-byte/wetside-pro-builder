/**
 * Compresses an uploaded image File in-browser using Canvas before upload
 * to save mobile bandwidth, respect document size bounds, and keep Global Friends fast.
 */
export async function compressImageFile(
  file: File,
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {}
): Promise<{ file: File; originalBytes: number; compressedBytes: number }> {
  const maxWidth = options.maxWidth ?? 960;
  const maxHeight = options.maxHeight ?? 960;
  const quality = options.quality ?? 0.78;
  const originalBytes = file.size;

  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return { file, originalBytes, compressedBytes: file.size };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxWidth || height > maxHeight) {
        const ratio = Math.min(maxWidth / width, maxHeight / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ file, originalBytes, compressedBytes: file.size });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve({ file, originalBytes, compressedBytes: file.size });
            return;
          }
          const safeName = file.name.replace(/\.[^.]+$/, '') + '.webp';
          const compressed = new File([blob], safeName, {
            type: blob.type || 'image/webp',
            lastModified: Date.now(),
          });
          resolve({
            file: compressed,
            originalBytes,
            compressedBytes: compressed.size,
          });
        },
        'image/webp',
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ file, originalBytes, compressedBytes: file.size });
    };

    img.src = url;
  });
}
