// Voice packs the studio / `npm run voices` can generate.
// Cloud presets use Microsoft neural voices (needs Azure Speech or the edge-tts CLI);
// Piper presets run fully offline after `npm run piper:setup`.
// rate/pitch are prosody offsets; slow and slightly low reads as calmer. For Piper, lower
// noise / noiseW than the defaults (0.667 / 0.8) gives a steadier, more soothing delivery.
const calm = { noise: 0.5, noiseW: 0.6 };

export const VOICE_PRESETS = [
  { id: 'aria', label: 'Aria', desc: 'Soft, warm American female', voice: 'en-US-AriaNeural', rate: '-24%', pitch: '-4%' },
  { id: 'guy', label: 'Guy', desc: 'Deep, grounded American male', voice: 'en-US-GuyNeural', rate: '-22%', pitch: '-10%' },
  { id: 'sonia', label: 'Sonia', desc: 'Gentle British female', voice: 'en-GB-SoniaNeural', rate: '-22%', pitch: '-3%' },
  { id: 'ryan', label: 'Ryan', desc: 'Calm British male', voice: 'en-GB-RyanNeural', rate: '-22%', pitch: '-8%' },
  { id: 'neerja', label: 'Neerja', desc: 'Serene Indian English female', voice: 'en-IN-NeerjaNeural', rate: '-22%', pitch: '-2%' },
  { id: 'natasha', label: 'Natasha', desc: 'Airy Australian female', voice: 'en-AU-NatashaNeural', rate: '-22%', pitch: '-4%' },

  // Piper (offline). Voices: CMU ARCTIC (free licence), LibriVox recordings (public domain).
  { id: 'arjun', label: 'Arjun', desc: 'Calm, steady Indian English male', engine: 'piper', rate: '-13%', piper: { model: 'en_US-arctic-medium', speaker: 3, ...calm } },
  { id: 'meera', label: 'Meera', desc: 'Gentle Indian English female', engine: 'piper', rate: '-13%', piper: { model: 'en_US-arctic-medium', speaker: 15, ...calm } },
  { id: 'kristin', label: 'Kristin', desc: 'Soft, unhurried American female', engine: 'piper', rate: '-12%', piper: { model: 'en_US-kristin-medium', ...calm } },
  { id: 'cori', label: 'Cori', desc: 'Warm British female', engine: 'piper', rate: '-12%', piper: { model: 'en_GB-cori-high', ...calm } },
];
