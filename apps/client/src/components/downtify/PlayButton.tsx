import { Pause, Play } from 'lucide-react';

export interface PlayButtonProps {
  label?: string;
  playing?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}

/**
 * Exact TypeScript/TSX port of official Downtify `components/library/PlayButton.vue`.
 */
export function PlayButton({
  label = 'Play',
  playing = false,
  disabled = false,
  onClick,
  className = '',
}: PlayButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={playing ? 'Pause' : label}
      className={`flex size-14 shrink-0 items-center justify-center rounded-full bg-[var(--yimzo-accent,#F472B6)] text-[#180d14] shadow-[0_10px_30px_rgba(244,114,182,0.35)] transition-transform duration-150 ease-out hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {playing ? (
        <Pause size={20} className="fill-current" />
      ) : (
        <Play size={20} className="ml-0.5 fill-current" />
      )}
    </button>
  );
}

export default PlayButton;
