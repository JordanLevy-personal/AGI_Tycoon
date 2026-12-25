import { describe, it } from 'vitest';
import { expectFrontierSurvivesAndRegainsLead } from './campaigns';

// See frontier-seeds-1.spec.ts.
describe('Frontier difficulty, seeds 15 to 20', () => {
  it.each([15, 16, 17, 18, 19, 20])(
    'survives and regains every observed benchmark loss on seed %i',
    expectFrontierSurvivesAndRegainsLead,
  );
});
