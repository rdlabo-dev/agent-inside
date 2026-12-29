import { make } from '../confirmation/build.mjs';
import { translated } from '../prototype/decisions.mjs';
import { evaluatePlan } from '../prototype/executor.mjs';
import { main } from './audit.mjs';

main(make(), translated, evaluatePlan);
