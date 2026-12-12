import type { CSSProperties } from 'react';

export const designNumbers = {
  minWidth: [0, 2400], maxWidth: [24, 2400], minHeight: [0, 4000], maxHeight: [24, 4000],
  marginTop: [0, 240], marginRight: [0, 240], marginBottom: [0, 240], marginLeft: [0, 240],
  paddingTop: [0, 240], paddingRight: [0, 240], paddingBottom: [0, 240], paddingLeft: [0, 240],
  gap: [0, 240], columnWidth: [80, 1200], opacity: [10, 100],
  borderWidth: [0, 24], borderRadius: [0, 240], fontSize: [10, 120],
  fontWeight: [100, 900], lineHeight: [10, 300], letterSpacing: [-3, 24],
} as const;

export const designChoices = {
  fontFamily: ['sans-serif', 'serif', 'monospace'],
  shadow: ['none', 'small', 'large'],
  hover: ['none', 'brighten', 'darken'],
  animation: ['none', 'fade'],
} as const;

export const designColors = ['borderColor', 'gradientColor', 'color'] as const;
type NumberField = keyof typeof designNumbers;
type ChoiceField = keyof typeof designChoices;
export type BuilderDesign = Partial<Record<NumberField, number> &
  { [K in ChoiceField]: typeof designChoices[K][number] } &
  Record<typeof designColors[number] | 'backgroundImage', string>>;

function isOption<T extends string>(choices: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && choices.some(choice => choice === value);
}

function safeImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

export function normalizeBuilderDesign(value: unknown): BuilderDesign | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const source = value as Record<string, unknown>;
  const design: BuilderDesign = {};
  for (const [field, [min, max]] of Object.entries(designNumbers) as [NumberField, readonly [number, number]][]) {
    const number = source[field];
    if (typeof number === 'number' && Number.isSafeInteger(number) && number >= min && number <= max) design[field] = number;
  }
  for (const field of designColors) {
    const color = source[field];
    if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) design[field] = color;
  }
  if (isOption(designChoices.fontFamily, source.fontFamily)) design.fontFamily = source.fontFamily;
  if (isOption(designChoices.shadow, source.shadow)) design.shadow = source.shadow;
  if (isOption(designChoices.hover, source.hover)) design.hover = source.hover;
  if (isOption(designChoices.animation, source.animation)) design.animation = source.animation;
  design.backgroundImage = safeImageUrl(source.backgroundImage);
  return design;
}

const pixelFields = [
  'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'marginTop', 'marginRight',
  'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderWidth', 'borderRadius',
] as const;

const shadowStyles = {
  none: 'none',
  small: '0 4px 12px rgb(0 0 0 / 20%)',
  large: '0 14px 36px rgb(0 0 0 / 28%)',
} as const;

export function builderDesignStyle(design: BuilderDesign | undefined, background: unknown) {
  const style: CSSProperties & Record<`--builder-${string}`, string | number> = {};
  if (!design) return style;
  for (const name of pixelFields) {
    const pixels = design[name];
    if (pixels === undefined) continue;
    if (name === 'maxWidth' || name === 'minWidth') style[name] = `min(100%, ${pixels}px)`;
    else style[name] = pixels;
  }
  if (design.borderWidth !== undefined) style.borderStyle = 'solid';
  style.borderColor = design.borderColor;
  if (design.opacity !== undefined) style.opacity = design.opacity / 100;
  if (design.shadow) style.boxShadow = shadowStyles[design.shadow];
  const layers: string[] = [];
  if (design.gradientColor) {
    const start = typeof background === 'string' && /^#[\da-f]{6}$/i.test(background) ? background : 'transparent';
    layers.push(`linear-gradient(135deg, ${start}, ${design.gradientColor})`);
  }
  const image = safeImageUrl(design.backgroundImage);
  if (image) layers.unshift(`url(${JSON.stringify(image)})`);
  if (layers.length) {
    style.backgroundImage = layers.join(', ');
    style.backgroundPosition = 'center';
    style.backgroundSize = 'cover';
  }
  if (design.color) style['--builder-color'] = design.color;
  if (design.fontFamily) style['--builder-font'] = design.fontFamily;
  if (design.fontSize !== undefined) style['--builder-font-size'] = `${design.fontSize}px`;
  if (design.fontWeight !== undefined) style['--builder-font-weight'] = design.fontWeight;
  if (design.lineHeight !== undefined) style['--builder-line-height'] = `${design.lineHeight}px`;
  if (design.letterSpacing !== undefined) style['--builder-letter-spacing'] = `${design.letterSpacing}px`;
  if (design.gap !== undefined) style['--builder-gap'] = `${design.gap}px`;
  return style;
}
