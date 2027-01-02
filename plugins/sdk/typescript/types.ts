import type { names } from './dimensions.js';

export type MeasurementOptions = {
  dimensions?: readonly (typeof names)[number][];
};
