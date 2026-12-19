import { href } from '../lib/url';
import profile from './profile.json';

const panels: Record<string, [string, string, string, string, string]> = {
  acr: [
    'Corrective RAG',
    'The reference library',
    'An assistant checks its sources before answering questions about FastAPI.',
    'Reject a source',
    'Weak evidence triggers a query rewrite. If the new search still falls short, the assistant can abstain.',
  ],
  mlops: [
    'Predictive maintenance',
    'The cutaway engine',
    'A model estimates how much useful life a turbofan has left from its sensor readings.',
    'Shift the readings',
    'The incoming readings drift from the training data. Monitoring flags the change for a retraining check.',
  ],
  governor: [
    'Governor',
    'The night signal',
    'A budget monitor helps coding agents save their work before they run out of quota.',
    'Drain the budget',
    'The signal turns red. The agent enters wind-down and saves a checkpoint before the cutoff.',
  ],
  gateway: [
    'ML inference gateway',
    'The switchboard',
    'A Java gateway batches individual requests for a Python inference service.',
    'Send 16 requests',
    'A full batch goes to the model immediately, without waiting for the 15 ms timer.',
  ],
  'ai-calc': [
    'AI-Calc',
    'The drawing arm',
    'Two agents read a handwritten problem, work through the solution and extract the answer.',
    'Interrupt the solver',
    'After retries, the fallback model takes over. The second agent extracts the answer.',
  ],
  'fake-news': [
    'Fake news detection',
    'The press',
    'A classifier weighs the language of a claim alongside its speaker’s history.',
    'Inspect the evidence',
    'The classifier brings together TF-IDF values from the text and 27 features describing the speaker.',
  ],
  'dsa-prep': [
    'DSA Prep',
    'The revision tree',
    'A Python companion tracks programming problems and organizes revision by topic.',
    'Revisit a problem',
    'A previously solved problem returns for practice alongside related problems.',
  ],
  skyfall: [
    'SkyFall',
    'The screen in layers',
    'A voice assistant reads your screen, plans the clicks and does them while you watch.',
    'Move your mouse',
    'Your input always wins. SkyFall stops at once and hands the desktop back.',
  ],
};

export const works = profile.projects.map((p, i) => {
  const [name, scene, summary, trigger, result] = panels[p.id];
  const studio = ['ai-calc', 'fake-news', 'dsa-prep'].includes(p.id);
  return {
    ...p,
    name,
    scene,
    summary,
    trigger,
    result,
    number: String(i + 1).padStart(2, '0'),
    url: href(studio ? 'lab/studio/#' + p.id : 'lab/' + p.id + '/'),
  };
});
