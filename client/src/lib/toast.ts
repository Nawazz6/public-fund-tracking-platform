export interface ToastMessage {
  id: number;
  message: string;
}

let toasts: ToastMessage[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function update(next: ToastMessage[]) {
  toasts = next;
  listeners.forEach((listener) => listener());
}

/** Shows a short success message that goes away by itself. Errors stay on the page instead. */
export function showToast(message: string) {
  update([...toasts.slice(-2), { id: nextId++, message }]);
}

export function dismissToast(id: number) {
  update(toasts.filter((toast) => toast.id !== id));
}

export function getToasts() {
  return toasts;
}

export function subscribeToToasts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
