import * as ToastPrimitive from '@radix-ui/react-toast';
import { CheckCircle2, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { dismissToast, getToasts, subscribeToToasts } from '@/lib/toast';

const VISIBLE_MS = 5000;

/** Mounted once. Call `showToast` from anywhere to add a message. */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToToasts, getToasts);
  return (
    <ToastPrimitive.Provider duration={VISIBLE_MS} swipeDirection="right">
      {toasts.map(({ id, message }) => (
        <ToastPrimitive.Root
          key={id}
          onOpenChange={(open) => {
            if (!open) dismissToast(id);
          }}
          className="flex items-start gap-3 rounded-lg border bg-card p-4 shadow-floating data-[state=open]:animate-rise-in"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <ToastPrimitive.Description className="min-w-0 flex-1 break-words text-sm">
            {message}
          </ToastPrimitive.Description>
          <ToastPrimitive.Close
            aria-label="Dismiss message"
            className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </ToastPrimitive.Close>
        </ToastPrimitive.Root>
      ))}
      <ToastPrimitive.Viewport className="fixed bottom-0 right-0 z-[60] flex w-full max-w-[400px] flex-col gap-2 p-4 outline-none" />
    </ToastPrimitive.Provider>
  );
}
