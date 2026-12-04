/* tslint:disable */
/* eslint-disable */

/**
 * The address of an argument buffer of `len` bytes.
 */
export function rustAnythingWireIn(len: number): number;

/**
 * This module's memory, where `index.cjs` reads and writes the wire buffers.
 */
export function rustAnythingWireMemory(): any;

/**
 * The address of the last result.
 */
export function rustAnythingWireOut(): number;

export function score(want: string, got: string): string;

/**
 * `score` over the binary wire.
 */
export function scoreWire(len: number): number;
