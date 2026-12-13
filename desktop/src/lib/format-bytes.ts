const byteUnits = ["B", "KiB", "MiB", "GiB", "TiB"];

const wholeBytes = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 0,
});

const scaledBytes = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "Unavailable";
  }

  let value = bytes === 0 ? 0 : bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < byteUnits.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const formatter = unitIndex === 0 ? wholeBytes : scaledBytes;
  return `${formatter.format(value)} ${byteUnits[unitIndex]}`;
}
