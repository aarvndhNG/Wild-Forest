const ONBOARD_KEY = 'wild_forest_onboarded_v1';

const STEPS = [
  { title: '1/3 Move & Look', text: 'Use WASD / Left Stick to move, Mouse / Right Screen to look around.' },
  { title: '2/3 Gather & Craft', text: 'Press E / Gather on trees & rocks, then open Craft (C) to build a campfire.' },
  { title: '3/3 Survive & Explore', text: 'Keep Food, Water & Temp up. Find bikes or boats to explore the island!' },
];

export function initOnboarding() {
  const box = document.getElementById('onboarding-hint');
  const titleEl = document.getElementById('onboard-title');
  const textEl = document.getElementById('onboard-text');
  const nextBtn = document.getElementById('btn-onboard-next');
  const skipBtn = document.getElementById('btn-onboard-skip');
  const orientHint = document.getElementById('orientation-hint');
  const orientDismiss = document.getElementById('btn-orient-dismiss');

  orientDismiss?.addEventListener('click', () => {
    if (orientHint) orientHint.hidden = true;
  });

  if (!box || localStorage.getItem(ONBOARD_KEY) === '1') return;

  let idx = 0;
  const render = () => {
    const s = STEPS[idx];
    if (titleEl) titleEl.textContent = s.title;
    if (textEl) textEl.textContent = s.text;
    if (nextBtn) nextBtn.textContent = idx === STEPS.length - 1 ? 'Done' : 'Next';
  };
  const finish = () => {
    box.hidden = true;
    localStorage.setItem(ONBOARD_KEY, '1');
  };

  nextBtn?.addEventListener('click', () => {
    if (idx < STEPS.length - 1) {
      idx += 1;
      render();
    } else {
      finish();
    }
  });
  skipBtn?.addEventListener('click', finish);

  render();
  box.hidden = false;
}
