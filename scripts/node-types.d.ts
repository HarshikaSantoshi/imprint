declare interface Buffer extends Uint8Array {
  writeUInt32BE(value: number, offset: number): this;
  writeUInt8(value: number, offset: number): this;
  write(text: string, offset: number, encoding?: string): number;
  toString(encoding?: string): string;
}

declare const Buffer: {
  alloc(size: number): Buffer;
  from(data: number[] | string, encoding?: string): Buffer;
  concat(list: Buffer[]): Buffer;
};

declare module 'fs' {
  export function mkdirSync(p: string, opts?: { recursive?: boolean }): string | undefined;
  export function writeFileSync(p: string, data: Buffer): void;
  export function existsSync(p: string): boolean;
  export function readFileSync(p: string, encoding: string): string;
}

declare module 'path' {
  export function join(...parts: string[]): string;
}

declare module 'zlib' {
  export function deflateSync(data: Buffer, opts?: { level?: number }): Buffer;
}
