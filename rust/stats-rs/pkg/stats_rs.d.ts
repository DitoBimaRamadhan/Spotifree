/* tslint:disable */
/* eslint-disable */

export function recentTracks(log: string, n: string): string;

/**
 * `recentTracks` over the binary wire.
 */
export function recentTracksWire(len: number): number;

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

export function tally(list: string): string;

/**
 * `tally` over the binary wire.
 */
export function tallyWire(len: number): number;

export function topTrackIds(log: string, n: string): string;

/**
 * `topTrackIds` over the binary wire.
 */
export function topTrackIdsWire(len: number): number;

export function wrappedData(log: string, year: string): string;

/**
 * `wrappedData` over the binary wire.
 */
export function wrappedDataWire(len: number): number;
