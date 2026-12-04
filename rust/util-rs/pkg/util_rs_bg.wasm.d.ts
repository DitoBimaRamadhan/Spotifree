/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const core: (a: number, b: number) => [number, number, number, number];
export const coreWire: (a: number) => [number, number, number];
export const coverStyle: (a: number, b: number) => [number, number, number, number];
export const coverStyleWire: (a: number) => [number, number, number];
export const fmtTime: (a: number, b: number) => [number, number, number, number];
export const fmtTimeWire: (a: number) => [number, number, number];
export const initials: (a: number, b: number) => [number, number, number, number];
export const initialsWire: (a: number) => [number, number, number];
export const rustAnythingWireIn: (a: number) => number;
export const rustAnythingWireMemory: () => any;
export const rustAnythingWireOut: () => number;
export const __wbindgen_externrefs: WebAssembly.Table;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __wbindgen_start: () => void;
