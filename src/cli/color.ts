// 极简 ANSI 颜色工具，避免引入额外依赖
const wrap =
  (code: string) =>
  (text: string): string =>
    `\x1b[${code}m${text}\x1b[0m`;

export const color = {
  cyan: wrap('36'),
  green: wrap('32'),
  red: wrap('31'),
  yellow: wrap('33'),
  gray: wrap('90'),
  bold: wrap('1'),
  dim: wrap('2'),
};

/** 检测是否需要禁用颜色（管道/非 TTY） */
const supportsColor = process.stdout.isTTY !== false && !process.env.NO_COLOR;

export const paint = (
  fn: (text: string) => string,
  text: string,
): string => (supportsColor ? fn(text) : text);
