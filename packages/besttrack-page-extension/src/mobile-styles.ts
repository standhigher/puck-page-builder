// 非 iframe 画布与后台共用视口，手机预览还需要响应画布自身的设备标记。
export const mobileCanvas = '.pb-canvas-frame[data-device="mobile"]';

export function mobileStyles(maxWidth: number, rules: string) {
  return `
@media (max-width: ${maxWidth}px) { ${rules} }
:where(${mobileCanvas}) { ${rules} }
`;
}
