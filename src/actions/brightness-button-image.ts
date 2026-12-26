import { BrightnessButtonSettings } from '../types/settings';

const SIZE = 144;
const PERCENTAGE_FONT_SIZE = 24;

/**
 * Whether the brightness counts as high.
 * In toggle mode this is when the current value is the higher of the two toggle values;
 * in every other mode it is 50% or above.
 */
export function isHighBrightness(settings: BrightnessButtonSettings, percentage: number): boolean {
  if (settings.operationMode === 'toggle') {
    const high = Math.max(settings.toggleValue1 ?? 0, settings.toggleValue2 ?? 100);
    return percentage === high;
  }
  return percentage >= 50;
}

// Icon shapes in a 512x512 space; the sun is centered on the monitor screen.
function sun(color: string): string {
  return `
            <g fill="${color}" transform="translate(256, 220)">
              <circle cx="0" cy="0" r="32" />
              <g stroke="${color}" stroke-width="14" stroke-linecap="round">
                <line x1="0" y1="-55" x2="0" y2="-75" />
                <line x1="38.89" y1="-38.89" x2="53.03" y2="-53.03" />
                <line x1="55" y1="0" x2="75" y2="0" />
                <line x1="38.89" y1="38.89" x2="53.03" y2="53.03" />
                <line x1="0" y1="55" x2="0" y2="75" />
                <line x1="-38.89" y1="38.89" x2="-53.03" y2="53.03" />
                <line x1="-55" y1="0" x2="-75" y2="0" />
                <line x1="-38.89" y1="-38.89" x2="-53.03" y2="-53.03" />
              </g>
            </g>`;
}

const MONITOR_STAND = `
          <rect x="226" y="360" width="60" height="25" />
          <rect x="156" y="385" width="200" height="30" rx="4" />`;

// The outlined screen keeps the filled screen's outer edge (56,80 400x280 rx30).
const OUTLINE_WIDTH = 28;
const OUTLINED_SCREEN = `
          <rect x="${56 + OUTLINE_WIDTH / 2}" y="${80 + OUTLINE_WIDTH / 2}"
                width="${400 - OUTLINE_WIDTH}" height="${280 - OUTLINE_WIDTH}" rx="${30 - OUTLINE_WIDTH / 2}"
                fill="#000000" stroke="#ffffff" stroke-width="${OUTLINE_WIDTH}" />`;

function getBrightnessIcon(outlined: boolean): string {
  // Inline SVG icon (scaled down from 512x512 to fit in the button)
  const iconSize = 64;
  const scale = iconSize / 512;

  const monitor = outlined
    ? `${OUTLINED_SCREEN}
        <g fill="#ffffff">${MONITOR_STAND}</g>
        ${sun('#ffffff')}`
    : `<defs>
          <mask id="brightness-cutout">
            <rect width="512" height="512" fill="white"/>${sun('black')}
          </mask>
        </defs>
        <g fill="#ffffff" mask="url(#brightness-cutout)">
          <rect x="56" y="80" width="400" height="280" rx="30" />${MONITOR_STAND}
        </g>`;

  return `
      <g transform="translate(${72 - 256 * scale}, ${72 - 256 * scale}) scale(${scale})">
        ${monitor}
      </g>
    `;
}

/**
 * Builds the key image: percentage at the top, monitor icon in the middle.
 * The monitor screen is filled white with a sun cutout, or with `outlined`,
 * drawn as a white outline with a white sun inside.
 */
export function createBrightnessSvg(percentage: number, outlined = false): string {
  return `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#000000" rx="0"/>

      <!-- Percentage at top -->
      <text x="${SIZE / 2}" y="20" text-anchor="middle" dominant-baseline="hanging"
            font-family="Arial, sans-serif" font-size="${PERCENTAGE_FONT_SIZE}" font-weight="bold"
            fill="#ffffff">${percentage}%</text>

      <!-- Brightness icon in center -->
      ${getBrightnessIcon(outlined)}
    </svg>`;
}
