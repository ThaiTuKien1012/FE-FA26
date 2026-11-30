export async function validateProductImage(file: File, decode = async (value: File) => {
  const image = await createImageBitmap(value);
  const size = { width: image.width, height: image.height };
  image.close();
  return size;
}) {
  if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('Choose a PNG or JPEG image.');
  if (file.size > 2 * 1024 * 1024) throw new Error('Maximum file size is 2 MiB.');
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  const jpeg = [255, 216, 255].every((byte, index) => bytes[index] === byte);
  if ((file.type === 'image/png' && !png) || (file.type === 'image/jpeg' && !jpeg)) throw new Error('Choose a PNG or JPEG image.');
  const { width, height } = await decode(file).catch(() => { throw new Error('This image could not be decoded.'); });
  if (width > 4000 || height > 4000) throw new Error('Maximum image dimensions are 4000 × 4000 pixels.');
}
