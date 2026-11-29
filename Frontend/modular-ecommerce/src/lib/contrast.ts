export function contrastingText(background: string): '#ffffff' | '#000000' {
  const color = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(background)?.[1];
  if (!color) return '#ffffff';

  const hex = color.length === 3 ? [...color].map(channel => channel.repeat(2)).join('') : color;
  const linear = [0, 2, 4].map(index => {
    const channel = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}
