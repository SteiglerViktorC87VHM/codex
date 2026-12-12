import { BadRequestException } from '@nestjs/common';
import { validateBuilderVideo } from './builder-video';

describe('Builder video settings', () => {
  it('accepts a direct video, a poster, and a WebVTT subtitle', () => {
    expect(() =>
      validateBuilderVideo({
        url: 'https://media.example.test/video.webm?v=2',
        poster: 'https://media.example.test/cover.jpg',
        captions: 'https://media.example.test/hu.vtt',
        caption: 'Bemutató',
      }),
    ).not.toThrow();
    expect(() => validateBuilderVideo({ url: '' })).not.toThrow();
  });

  it.each([
    { url: 'http://media.example.test/video.mp4' },
    { url: '<video src="https://media.example.test/video.mp4">' },
    { url: 'https://account:password@media.example.test/video.mp4' },
    { url: 'https://media.example.test/index.html?video.mp4' },
    { poster: 'https://media.example.test/cover.svg' },
    { captions: 'https://media.example.test/captions.html' },
  ])('refuses unsupported media %j', (content) => {
    expect(() => validateBuilderVideo(content)).toThrow(BadRequestException);
  });
});
