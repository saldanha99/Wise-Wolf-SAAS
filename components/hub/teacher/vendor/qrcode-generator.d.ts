export interface QRCode {
  addData(data: string, mode?: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
  createSvgTag(opts: { cellSize?: number; margin?: number; scalable?: boolean; alt?: string; title?: string }): string;
  createDataURL(cellSize?: number, margin?: number): string;
}
declare function qrcode(typeNumber: number, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H'): QRCode;
export default qrcode;
