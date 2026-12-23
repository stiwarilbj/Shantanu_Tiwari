import { cssAlpha, sortByLightness } from '../engine/color.js'

const percent = value => `${Math.round(value * 100)}%`

/** The design's colors and node positions as layered CSS gradients. An impression of the artwork, not a copy of it. */
export function gradientCss(design) {
  const base = sortByLightness(design.palette)
  const spots = design.nodes.slice(0, 5).map(node => {
    const color = node.color ?? design.palette[node.index % design.palette.length]
    return `radial-gradient(ellipse 70% 65% at ${percent(node.x)} ${percent(node.y)}, ${color}, ${cssAlpha(color, 0)} 70%)`
  })
  return `background:\n  ${[...spots, `linear-gradient(135deg, ${base[0]}, ${base.at(-1)})`].join(',\n  ')};`
}

export function glassCss(design) {
  const tint = sortByLightness(design.palette).at(-1)
  return `background: ${cssAlpha(tint, 0.22)};
border: 1px solid rgba(255, 255, 255, 0.35);
border-radius: 24px;
box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 16px 40px rgba(16, 32, 64, 0.2);
-webkit-backdrop-filter: blur(18px) saturate(150%);
backdrop-filter: blur(18px) saturate(150%);`
}

/** A moving background that needs no video, script, or image. */
export function webBackground(design, seconds = 14) {
  const base = sortByLightness(design.palette)
  const spots = design.nodes.slice(0, 4).map((node, i) => {
    const color = node.color ?? design.palette[node.index % design.palette.length]
    const [dx, dy] = [[18, 12], [-16, 14], [14, -16], [-14, -12]][i]
    return `  .studio-background i:nth-child(${i + 1}) {
    left: ${Math.round(node.x * 100 - 40)}%;
    top: ${Math.round(node.y * 100 - 40)}%;
    background: radial-gradient(closest-side, ${color}, ${cssAlpha(color, 0)});
    --x: ${dx}%;
    --y: ${dy}%;
    animation-delay: ${-Math.round(((i * seconds) / 4) * 10) / 10}s;
  }`
  })
  return `<div class="studio-background" aria-hidden="true"><i></i><i></i><i></i><i></i></div>

<style>
  .studio-background {
    position: fixed;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    background: linear-gradient(135deg, ${base[0]}, ${base.at(-1)});
  }
  .studio-background i {
    position: absolute;
    width: 80%;
    height: 80%;
    animation: studio-drift ${seconds}s ease-in-out infinite;
  }
${spots.join('\n')}
  @keyframes studio-drift {
    50% { transform: translate(var(--x), var(--y)) scale(1.15); }
  }
  @media (prefers-reduced-motion: reduce) {
    .studio-background i { animation: none; }
  }
</style>
`
}
