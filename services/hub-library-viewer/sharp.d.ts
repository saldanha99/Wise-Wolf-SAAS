// O sharp (nativo) só existe dentro da imagem do serviço (Dockerfile); a raiz do projeto não o instala.
declare module 'sharp' {
  interface Sharp {
    extend(o: { bottom: number; background: string }): Sharp;
    resize(o: { width?: number; withoutEnlargement?: boolean }): Sharp;
    flatten(o: { background: string }): Sharp;
    png(): Sharp;
    webp(o: { quality: number; effort?: number }): Sharp;
    composite(layers: Array<{ input: Buffer; top: number; left: number }>): Sharp;
    metadata(): Promise<{ width?: number; height?: number }>;
    toFile(path: string): Promise<unknown>;
    toBuffer(): Promise<Buffer>;
  }
  function sharp(input: string | Buffer): Sharp;
  export default sharp;
}
