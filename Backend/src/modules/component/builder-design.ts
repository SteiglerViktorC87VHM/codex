import { BadRequestException } from '@nestjs/common';

const limits: Readonly<Record<string, readonly [number, number]>> = {
  minWidth: [0, 2400],
  maxWidth: [24, 2400],
  minHeight: [0, 4000],
  maxHeight: [24, 4000],
  marginTop: [0, 240],
  marginRight: [0, 240],
  marginBottom: [0, 240],
  marginLeft: [0, 240],
  paddingTop: [0, 240],
  paddingRight: [0, 240],
  paddingBottom: [0, 240],
  paddingLeft: [0, 240],
  gap: [0, 240],
  columnWidth: [80, 1200],
  opacity: [10, 100],
  borderWidth: [0, 24],
  borderRadius: [0, 240],
  fontSize: [10, 120],
  fontWeight: [100, 900],
  lineHeight: [10, 300],
  letterSpacing: [-3, 24],
};

const choices: Readonly<Record<string, readonly string[]>> = {
  fontFamily: ['sans-serif', 'serif', 'monospace'],
  shadow: ['none', 'small', 'large'],
  hover: ['none', 'brighten', 'darken'],
  animation: ['none', 'fade'],
};

function isHttpsImage(value: string) {
  if (value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function validateBuilderDesign(value: unknown) {
  const invalid = () =>
    new BadRequestException('Érvénytelen haladó megjelenítési beállítás.');
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid();
  for (const [field, setting] of Object.entries(value) as [string, unknown][]) {
    if (Object.hasOwn(limits, field)) {
      const [min, max] = limits[field];
      if (
        typeof setting !== 'number' ||
        !Number.isSafeInteger(setting) ||
        setting < min ||
        setting > max
      )
        throw invalid();
    } else if (Object.hasOwn(choices, field)) {
      if (typeof setting !== 'string' || !choices[field].includes(setting))
        throw invalid();
    } else if (field === 'backgroundImage') {
      if (typeof setting !== 'string' || !isHttpsImage(setting))
        throw invalid();
    } else if (
      field === 'borderColor' ||
      field === 'gradientColor' ||
      field === 'color'
    ) {
      if (typeof setting !== 'string' || !/^#[\da-f]{6}$/i.test(setting))
        throw invalid();
    } else {
      throw invalid();
    }
  }
}
