/** Avatar — a player or club photo that falls back to initials when there is no image or it fails to load. */
import { useEffect, useState } from 'preact/hooks';
import { initials } from '../lib/format';

export interface AvatarProps {
  name?: string;
  src?: string | null;
  size?: number;
  square?: boolean;
  className?: string;
}

export default function Avatar({ name, src, size = 44, square, className = '' }: AvatarProps) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  const style = `width:${size}px;height:${size}px;font-size:${Math.max(11, Math.round(size * 0.36))}px;`;
  const cls = `cm-avatar${square ? ' cm-avatar--square' : ''} ${className}`.trim();
  if (src && !broken) {
    return <img class={cls} style={style} src={src} alt={name ? `${name} photo` : ''} width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} />;
  }
  return <span class={`${cls} cm-avatar--initials`} style={style} role="img" aria-label={name || 'No photo'}>{initials(name)}</span>;
}
