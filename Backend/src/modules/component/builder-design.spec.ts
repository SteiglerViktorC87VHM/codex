import { BadRequestException } from '@nestjs/common';
import { validateBuilderDesign } from './builder-design';

describe('Builder design settings', () => {
  it('accepts bounded design controls and explicit HTTPS image URLs', () => {
    expect(() =>
      validateBuilderDesign({
        paddingBottom: 12,
        minWidth: 0,
        opacity: 90,
        backgroundImage: 'https://media.example.test/background.jpg?v=2',
        gradientColor: '#ffffff',
        animation: 'fade',
        fontFamily: 'monospace',
      }),
    ).not.toThrow();
  });

  it.each([
    { paddingBottom: -1 },
    { minWidth: 1000000 },
    { letterSpacing: 0.3 },
    { fontFamily: 'url(https://media.example.test/font)' },
    { backgroundImage: 'data:image/svg+xml,test' },
    { backgroundImage: 'https://user@example.test/image.jpg' },
    { gradientColor: 'url(example.test)' },
    { css: 'transform: scale(2)' },
  ])('refuses invalid or unsupported overrides %j', (design) => {
    expect(() => validateBuilderDesign(design)).toThrow(BadRequestException);
  });
});
