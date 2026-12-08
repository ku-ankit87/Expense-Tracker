function decodeImageFromFile(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode selected image file.'));
    };
    img.src = objectUrl;
  });
}

export async function compressAvatarForStorage(file: File): Promise<string> {
  const isImage =
    file.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name);
  if (!isImage) {
    throw new Error('Please choose a valid image file (JPG, PNG, WEBP, or GIF).');
  }

  const img = await decodeImageFromFile(file);
  const srcWidth = Math.max(1, img.naturalWidth || img.width || 256);
  const srcHeight = Math.max(1, img.naturalHeight || img.height || 256);
  const cropSize = Math.min(srcWidth, srcHeight);
  const sx = Math.floor((srcWidth - cropSize) / 2);
  const sy = Math.floor((srcHeight - cropSize) / 2);

  const attempts = [
    { size: 256, quality: 0.84 },
    { size: 224, quality: 0.74 },
    { size: 192, quality: 0.64 },
  ];

  for (const { size, quality } of attempts) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is unavailable in this browser.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, size, size);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= 160000) {
      return dataUrl;
    }
  }

  throw new Error('Profile photo is too large after compression. Please pick a smaller image.');
}
