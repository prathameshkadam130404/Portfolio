// Illustrations only. The live projects, reported metrics and data never change.
type Trial = {
  label: string;
  states: string[];
  descriptions: string[];
};
const trials: Record<string, Trial> = {
  acr: {
    label: 'Retrieved evidence',
    states: ['Relevant', 'Partial', 'Rejected'],
    descriptions: [
      'The evidence passes grading. The assistant can answer with citations.',
      'The retrieval is incomplete. The agent looks for supporting material before it answers.',
    ],
  },
  mlops: {
    label: 'Sensor distribution',
    states: ['Stable', 'Shifting', 'Drifting'],
    descriptions: [
      'The readings resemble the training set. The current model stays in service.',
      'The distribution starts to move. Compare the new readings with the training baseline.',
    ],
  },
  governor: {
    label: 'Quota pressure',
    states: ['Low', 'Rising', 'Critical'],
    descriptions: [
      'The budget allows another turn. The agent keeps a journal of its work.',
      'The burn rate forecasts a shortfall. The agent can reduce the scope of the next task.',
    ],
  },
  gateway: {
    label: 'Requests at 0 ms',
    states: Array.from({ length: 16 }, (_, i) => String(i + 1)),
    descriptions: Array.from(
      { length: 15 },
      (_, i) => `${i + 1} of 16 slots filled. With no further arrivals, the timer dispatches this batch at 15 ms.`,
    ),
  },
  'ai-calc': {
    label: 'First model',
    states: ['Responds', 'Times out', 'Unavailable'],
    descriptions: [
      'The solver returns its working. The extraction agent isolates the answer.',
      'The request times out. The system waits before retrying the solver.',
    ],
  },
  'fake-news': {
    label: 'Feature view',
    states: ['Text', 'Speaker', 'Combined'],
    descriptions: [
      'TF-IDF weights describe which words distinguish a claim from the rest of the corpus.',
      'The speaker’s history and metadata contribute 27 features. These alone cannot establish whether a statement is true.',
    ],
  },
  'dsa-prep': {
    label: 'Practice stage',
    states: ['New', 'Solved', 'Revision'],
    descriptions: [
      'Choose a problem from a topic and start working through it.',
      'Mark the solution complete. The problem stays in the practice record.',
    ],
  },
  skyfall: {
    label: 'Your hand on the mouse',
    states: ['Still', 'Nudged', 'Moving'],
    descriptions: [
      'SkyFall circles the field it means and moves its own pointer there to click.',
      'It sees the input, finishes nothing new and waits.',
    ],
  },
};
export function mountTrials(bench: HTMLElement) {
  for (const details of bench.querySelectorAll<HTMLElement>('[data-trial]')) {
    const config = trials[details.dataset.trial!];
    if (!config) continue;
    const area = details.querySelector<HTMLElement>('.trial')!;
    const slider = area.querySelector('input')!;
    const value = area.querySelector('output')!;
    const result = details.querySelector<HTMLElement>('[data-result]')!;
    const final = result.textContent;
    area.querySelector('label')!.textContent = config.label;
    slider.max = String(config.states.length - 1);
    slider.value = slider.max;
    function update() {
      const index = Number(slider.value);
      value.textContent = config.states[index];
      slider.setAttribute('aria-valuetext', config.states[index]);
      result.textContent = config.descriptions[index] ?? final;
    }
    slider.addEventListener('input', update);
    update();
    area.hidden = false;
  }
}
