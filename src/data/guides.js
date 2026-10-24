// What each exercise is for and how to do it. Shown on the guide screen before a session and
// spoken / subtitled during the first cycle.
//   steps[kind] = { text, say } — text shows on screen; say is a phrase key from phrases.js.
//   depth: how full the breath is, which also shapes the example breath sound.

const nose = { text: 'Breathe in slowly through your nose.', say: 'how_inhale_nose' };
const holdFull = { text: 'Hold with lungs full. Keep your throat and shoulders soft.', say: 'how_hold_full' };
const outNose = { text: 'Let the air flow out slowly through your nose.', say: 'how_exhale_nose' };
const restEmpty = { text: 'Pause with lungs empty. Stay relaxed and still.', say: 'how_rest_empty' };

export const GUIDES = {
  coherent: {
    purpose: 'Calms and balances you. A wonderful daily practice and an all-round stress reliever.',
    facts: [
      'Breathing about 5–6 times a minute is called resonance breathing — it makes your heart-rate variability swing the widest, a sign of a relaxed, flexible nervous system.',
      'It is the rhythm used in heart-rate-variability biofeedback training.',
    ],
    position: 'Sit upright with your back supported and feet flat, or lie on your back. Rest one hand on your belly.',
    depth: 'Comfortable — about 70% of a full breath. Smooth and silent, never forced.',
    breath: 'normal',
    steps: {
      inhale: { text: 'Breathe in through your nose. Let your belly rise first, then your ribs.', say: 'how_inhale_nose' },
      exhale: { text: 'Breathe out slowly through your nose as your belly falls. No pause at the top or bottom.', say: 'how_exhale_nose' },
    },
  },
  extended: {
    purpose: 'Winds you down. Lengthening the out-breath is one of the simplest ways to tell your body it is safe.',
    facts: [
      'Your heart naturally speeds up a little as you breathe in and slows as you breathe out, so longer out-breaths tilt you toward calm.',
      'Lovely before sleep, after a stressful call, or whenever you feel wound up.',
    ],
    position: 'Any comfortable position — sitting, reclining, or lying down.',
    depth: 'A natural breath in, an unhurried breath out — soft, like slowly fogging a mirror.',
    breath: 'normal',
    steps: {
      inhale: nose,
      exhale: { text: 'Breathe out slowly through your nose or gently pursed lips, taking the whole count.', say: 'how_exhale_nose' },
    },
  },
  box: {
    purpose: 'Steadies and focuses you. Ideal when you need to stay calm and clear under pressure.',
    facts: [
      'Often called “tactical breathing” — it is taught to soldiers, police and first responders to stay composed in high-stress moments.',
      'Four equal sides make it easy to follow without a timer: trace a square in your mind.',
    ],
    position: 'Sit upright with your feet flat on the floor, shoulders relaxed and hands resting on your thighs.',
    depth: 'Full but comfortable breaths. The holds should feel calm — shorten them if you ever feel strained.',
    breath: 'normal',
    steps: {
      inhale: { text: 'Breathe in through your nose, filling your lungs.', say: 'how_inhale_nose' },
      hold: holdFull,
      exhale: { text: 'Breathe out smoothly until your lungs are empty.', say: 'how_exhale_nose' },
      rest: restEmpty,
    },
  },
  478: {
    purpose: 'Deeply relaxing — a favourite for falling asleep or quieting anxious thoughts.',
    facts: [
      'Popularised by Dr Andrew Weil and based on yogic breathing (pranayama).',
      'Rest the tip of your tongue on the ridge just behind your upper front teeth for the whole exercise.',
      'It can feel intense or make you light-headed at first. Start with four cycles and build up.',
    ],
    position: 'Sit with your back straight, or lie in bed if you are using it to fall asleep.',
    depth: 'A quiet, full breath in; a long, complete breath out that you can hear.',
    breath: 'deep',
    steps: {
      inhale: { text: 'Close your mouth and breathe in quietly through your nose.', say: 'how_inhale_nose' },
      hold: { text: 'Hold your breath gently.', say: 'how_hold_full' },
      exhale: { text: 'Breathe out completely through your mouth with a whoosh, lips slightly pursed.', say: 'how_exhale_mouth' },
    },
  },
  sigh: {
    purpose: 'Releases stress fast — the quickest known way to calm down in the moment.',
    facts: [
      'Your body does this naturally when you cry or are about to fall asleep, to reopen tiny collapsed air sacs and offload carbon dioxide.',
      'A 2023 Stanford study found five minutes a day of “cyclic sighing” improved mood and slowed breathing more than mindfulness meditation did.',
    ],
    position: 'Any position — it works standing, walking or at your desk.',
    depth: 'Deep. A big breath in, a second short sip to fill your lungs completely, then a long sigh out.',
    breath: 'deep',
    steps: {
      inhale: { text: 'Take a deep breath in through your nose.', say: 'how_inhale_deep' },
      inhale2: { text: 'Without breathing out, sip in a little more to fill right up.', say: 'how_inhale2' },
      exhale: { text: 'A long, slow sigh out through your mouth — all the way.', say: 'how_exhale_sigh' },
      rest: { text: 'Pause briefly before the next breath.', say: 'how_rest_empty' },
    },
  },
  trance: {
    purpose: 'Slows everything down — for deep meditation, body scans and drifting toward sleep.',
    facts: [
      'At about three breaths a minute this is far slower than everyday breathing (12–20 a minute).',
      'Very slow breathing is part of many yogic and contemplative traditions.',
      'If you feel air-hungry or dizzy, take a normal breath and rejoin on the next cycle.',
    ],
    position: 'Lie on your back or recline, eyes closed, arms resting by your sides.',
    depth: 'Slow and deep, but quiet. Fill from belly to chest; release from chest to belly.',
    breath: 'deep',
    steps: {
      inhale: { text: 'Breathe in slowly through your nose — belly, then chest.', say: 'how_inhale_deep' },
      hold: { text: 'Rest at the top, completely still.', say: 'how_hold_full' },
      exhale: { text: 'Release slowly through your nose — chest, then belly.', say: 'how_exhale_nose' },
      rest: { text: 'Rest at the bottom. Let the stillness spread.', say: 'how_rest_empty' },
    },
  },
  energise: {
    purpose: 'A gentle lift for focus and energy, without the jitters of faster techniques.',
    facts: [
      'Ten full, even breaths a minute — close to a relaxed natural pace, but deliberate.',
      'Great in the morning or for an afternoon dip.',
    ],
    position: 'Sit or stand tall, chest open, shoulders back and down.',
    depth: 'Full, active breaths through the nose — feel your ribs widen.',
    breath: 'normal',
    steps: {
      inhale: { text: 'Breathe in through your nose, ribs widening.', say: 'how_inhale_nose' },
      exhale: { text: 'Breathe out fully through your nose.', say: 'how_exhale_nose' },
    },
  },
  free: {
    purpose: 'No pacing — simply rest with the sound and visuals.',
    facts: ['Noticing your natural breath without changing it is the foundation of mindfulness meditation.'],
    position: 'Whatever feels comfortable.',
    depth: 'Natural. Just notice it.',
    breath: 'normal',
    steps: {},
  },
  custom: {
    purpose: 'Your own rhythm.',
    facts: ['Making the out-breath longer than the in-breath tends to calm you; equal or longer in-breaths are more energising.'],
    position: 'Sit upright or lie down comfortably.',
    depth: 'Comfortable and unforced.',
    breath: 'normal',
    steps: { inhale: nose, hold: holdFull, exhale: outNose, rest: restEmpty },
  },
};

export const getGuide = (id) => GUIDES[id] || GUIDES.custom;
