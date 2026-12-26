// The window's root: query cache, the open file, hash router, month and sync state,
// the rule editor, tooltips and toasts.

import { useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createHashRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { MonthProvider } from "@/lib/month-context";
import { SyncProvider } from "@/lib/sync";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { FileHost } from "@/components/files/file-host";
import { InstallPrompt } from "@/components/settings/install-dialog";
import { AppShell } from "@/components/layout/app-shell";
import { RuleEditorProvider } from "@/components/rules/rule-editor-provider";
import { HomePage } from "@/pages/home-page";
import { TransactionsPage } from "@/pages/transactions-page";
import { CategoriesPage } from "@/pages/categories-page";
import { RulesPage } from "@/pages/rules-page";
import { AccountsPage } from "@/pages/accounts-page";
import { SplitwisePage } from "@/pages/splitwise-page";
import { SettingsPage } from "@/pages/settings-page";
import { TrashPage } from "@/pages/trash-page";
import { ErrorPage } from "@/pages/error-page";

const queryClient = new QueryClient({
  defaultOptions: {
    // Local IPC does not flake; a failure is a real answer worth showing.
    queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false },
  },
});

const router = createHashRouter([
  {
    element: <AppShell />,
    errorElement: <ErrorPage />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/transactions", element: <TransactionsPage /> },
      { path: "/categories", element: <CategoriesPage /> },
      { path: "/rules", element: <RulesPage /> },
      { path: "/accounts", element: <AccountsPage /> },
      { path: "/splitwise", element: <SplitwisePage /> },
      { path: "/trash", element: <TrashPage /> },
      { path: "/settings", element: <SettingsPage /> },
      { path: "*", element: <ErrorPage notFound /> },
    ],
  },
]);

export function App() {
  // The toasts live outside the router, so they ask it where the user is.
  const path = useSyncExternalStore(router.subscribe, () => router.state.location.pathname);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {/* The start screen instead of everything below while no file is open (spec 56). */}
        <FileHost>
          <MonthProvider>
            <SyncProvider>
              <RuleEditorProvider>
                <RouterProvider router={router} />
              </RuleEditorProvider>
            </SyncProvider>
          </MonthProvider>
        </FileHost>
        {/* "Install CoinLeak?" on the first run of an AppImage (spec 58). */}
        <InstallPrompt />
        <Toaster top={path === "/splitwise"} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
