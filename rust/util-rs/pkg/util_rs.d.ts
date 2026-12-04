/* tslint:disable */
/* eslint-disable */

export function core(s: string): string;

/**
 * `core` over the binary wire.
 */
export function coreWire(len: number): number;

export function coverStyle(seed: string): string;

/**
 * `coverStyle` over the binary wire.
 */
export function coverStyleWire(len: number): number;

export function fmtTime(sec: string): string;

/**
 * `fmtTime` over the binary wire.
 */
export function fmtTimeWire(len: number): number;

export function initials(name: string): string;

/**
 * `initials` over the binary wire.
 */
export function initialsWire(len: number): number;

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
