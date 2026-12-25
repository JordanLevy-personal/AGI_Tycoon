import { describe, it } from 'vitest';
import { expectFrontierSurvivesAndRegainsLead } from './campaigns';

// See frontier-seeds-1.spec.ts.
describe('Frontier difficulty, seeds 8 to 14', () => {
  it.each([8, 9, 10, 11, 12, 13, 14])(
    'survives and regains every observed benchmark loss on seed %i',
    expectFrontierSurvivesAndRegainsLead,
  );
});
