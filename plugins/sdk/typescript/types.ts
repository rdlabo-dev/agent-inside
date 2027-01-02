import type { names } from './options.js';

export type MeasurementOptions = {
  dimensions?: readonly (typeof names)[number][];
};
