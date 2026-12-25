import { describe, it } from 'vitest';
import { expectFrontierSurvivesAndRegainsLead } from './campaigns';

// Twenty seeds, because a real regression once broke only three of them. Split
// across three files so they run side by side.
describe('Frontier difficulty, seeds 1 to 7', () => {
  it.each([1, 2, 3, 4, 5, 6, 7])(
    'survives and regains every observed benchmark loss on seed %i',
    expectFrontierSurvivesAndRegainsLead,
  );
});
