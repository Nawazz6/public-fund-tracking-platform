import { Outlet } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopNav } from '@/components/layout/TopNav';
import { WalletSigningModal } from '@/components/shared/WalletSigningModal';
import { NotificationProvider } from '@/contexts/NotificationProvider';

export function AppShell() {
  return (
    <NotificationProvider>
      <div className="min-h-screen bg-background">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-floating"
        >
          Skip to content
        </a>
        <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r lg:block">
          <Sidebar />
        </aside>
        <div className="lg:pl-64">
          <TopNav />
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1440px] px-4 py-8 outline-none lg:px-8">
            <Outlet />
          </main>
        </div>
        <WalletSigningModal />
      </div>
    </NotificationProvider>
  );
}
