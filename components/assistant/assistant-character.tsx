export type CharacterMood = 'idle' | 'thinking' | 'tip';

/**
 * The assistant's character: a plain magnifying glass, no face (Kevin,
 * 2026-12-06). Drawn in code so it follows the theme colors; the motion is CSS (globals.css)
 * and stops for anyone who asks for reduced motion.
 */
export function AssistantCharacter({ mood = 'idle', className }: { mood?: CharacterMood; className?: string }) {
  return (
    // The float is on the wrapper, not the svg: browsers animate a plain box on the compositor.
    <span className={`rr-char block ${className ?? ''}`} data-mood={mood}>
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true" focusable="false">
      {/* Handle, with a gold collar where it meets the rim */}
      <line x1="42" y1="42" x2="56" y2="56" strokeWidth="8" strokeLinecap="round" className="stroke-brand-burgundy" />
      <line x1="41" y1="41" x2="45" y2="45" strokeWidth="8" className="stroke-brand-gold" />
      {/* Lens and rim */}
      <circle cx="27" cy="27" r="20" strokeWidth="5" className="fill-brand-bg stroke-brand-gold" />
      {/* A glint on the glass */}
      <path d="M13.5 22 A14.5 14.5 0 0 1 22 13.5" fill="none" strokeWidth="2.5" strokeLinecap="round" className="rr-char-glint stroke-brand-cream/50" />
    </svg>
    </span>
  );
}
