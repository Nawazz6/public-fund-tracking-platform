import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/hooks/useTheme';

/** Follows the device until it is used for the first time. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label="Dark theme"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      className="relative inline-flex h-8 w-[60px] shrink-0 items-center justify-between rounded-full border bg-foreground/10 px-[7px] text-muted-foreground after:absolute after:-inset-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {/* `theme-thumb` keeps its slide while index.css stops every other transition */}
      <span
        className="theme-thumb absolute left-[2px] top-[2px] size-[26px] rounded-full bg-card shadow-subtle transition-transform duration-300 dark:translate-x-7 dark:bg-foreground motion-reduce:transition-none"
        aria-hidden="true"
      />
      <Sun className="relative size-4 text-foreground dark:text-muted-foreground" aria-hidden="true" />
      <Moon className="relative size-4 dark:text-background" aria-hidden="true" />
    </button>
  );
}
