import { BadRequestException } from '@nestjs/common';

const extensions = {
  url: /\.(mp4|webm|ogv|ogg)$/i,
  poster: /\.(avif|gif|jpe?g|png|webp)$/i,
  captions: /\.vtt$/i,
};

export function validateBuilderVideo(content: object) {
  const invalid = () =>
    new BadRequestException(
      'A videó, a borítókép és a felirat közvetlen HTTPS-címet igényel.',
    );
  for (const [field, extension] of Object.entries(extensions)) {
    const value: unknown = Reflect.get(content, field);
    if (value === undefined || value === '') continue;
    if (
      typeof value !== 'string' ||
      value.length > 2048 ||
      /[\u0000-\u001f\u007f]/.test(value.trim())
    )
      throw invalid();
    try {
      const url = new URL(value.trim());
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        !extension.test(url.pathname)
      )
        throw invalid();
    } catch {
      throw invalid();
    }
  }
  const caption: unknown = Reflect.get(content, 'caption');
  if (
    caption !== undefined &&
    (typeof caption !== 'string' || caption.length > 200)
  )
    throw invalid();
}
