import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { createBrowserRouter, createMemoryRouter, Navigate, RouterProvider, type RouteObject } from "react-router";
import { createApi, type Fetch } from "@smarternews/client";
import { AppContext, type AppServices } from "./app/context.ts";
import { applyStoredTheme } from "./lib/theme.ts";
import { readToken, writeToken } from "./lib/token-store.ts";
import { DigestPage } from "./digests/DigestPage.tsx";
import { ReaderPage } from "./reader/ReaderPage.tsx";
import { RunPage } from "./runs/RunPage.tsx";
import { RunsPage } from "./runs/RunsPage.tsx";
import { CategoryPage } from "./settings/CategoryPage.tsx";
import { DevicePage } from "./settings/DevicePage.tsx";
import { FeedsPage } from "./settings/FeedsPage.tsx";
import { FiltersPage } from "./settings/FiltersPage.tsx";
import { OperationsPage } from "./settings/OperationsPage.tsx";
import { RulesPage } from "./settings/RulesPage.tsx";
import { TermHighlightsPage } from "./settings/TermHighlightsPage.tsx";
import { SettingsPage } from "./settings/SettingsPage.tsx";
import { NotFound, Shell } from "./shell/Shell.tsx";
import { ToastProvider } from "./shell/toast.tsx";
import { TokenScreen } from "./shell/TokenScreen.tsx";

export interface AppProps {
  /** Where API calls go. The browser's fetch unless a test passes its own. */
  fetchImpl?: Fetch;
  /** Starts the app on these paths with an in-memory history, for tests. */
  initialEntries?: string[];
  now?: () => Date;
  /** Told the path and query after every navigation, for tests. */
  onLocation?: (path: string) => void;
  /** Given a way to move through the history, as the browser's back button does, for tests. */
  onHistory?: (go: (delta: number) => void) => void;
}

const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/unread" replace /> },
      { path: "unread/:articleId?", element: <ReaderPage view="unread" /> },
      { path: "all/:articleId?", element: <ReaderPage view="all" /> },
      { path: "starred/:articleId?", element: <ReaderPage view="starred" /> },
      { path: "generated/:articleId?", element: <ReaderPage view="generated" /> },
      { path: "feeds/:articleId?", element: <ReaderPage view="feeds" /> },
      { path: "infrequent/:articleId?", element: <ReaderPage view="infrequent" /> },
      { path: "uncategorized/:articleId?", element: <ReaderPage view="uncategorized" /> },
      { path: "recently-read/:articleId?", element: <ReaderPage view="recentlyRead" /> },
      { path: "annotations/:articleId?", element: <ReaderPage view="annotations" /> },
      { path: "c/:slug/generated/:articleId?", element: <ReaderPage view="category-generated" /> },
      { path: "c/:slug/:articleId?", element: <ReaderPage view="category" /> },
      { path: "f/:feedId/:articleId?", element: <ReaderPage view="feed" /> },
      { path: "search/:articleId?", element: <ReaderPage view="search" /> },
      { path: "s/:savedSearchId/:articleId?", element: <ReaderPage view="savedSearch" /> },
      { path: "mentions/:articleId?", element: <ReaderPage view="mention" /> },
      { path: "digests/:digestId?", element: <DigestPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "settings/device", element: <DevicePage /> },
      { path: "settings/operations", element: <OperationsPage /> },
      { path: "settings/categories/:categoryId", element: <CategoryPage /> },
      { path: "settings/feeds", element: <FeedsPage /> },
      { path: "settings/filters", element: <FiltersPage /> },
      { path: "settings/rules", element: <RulesPage /> },
      { path: "settings/term-highlights", element: <TermHighlightsPage /> },
      { path: "runs", element: <RunsPage /> },
      { path: "runs/:runId", element: <RunPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
];

export function App({ fetchImpl, initialEntries, now, onLocation, onHistory }: AppProps) {
  const [token, setTokenState] = useState<string | null>(readToken);
  const tokenRef = useRef(token);
  const queryClient = useMemo(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 5000, refetchOnWindowFocus: false } } }),
    [],
  );

  const services = useMemo<AppServices & { setToken: (next: string | null) => void }>(() => {
    const setToken = (next: string | null) => {
      tokenRef.current = next;
      writeToken(next);
      if (next === null) queryClient.clear();
      setTokenState(next);
    };
    const getToken = () => tokenRef.current;
    return {
      api: createApi({ fetchImpl, getToken, onUnauthorized: () => setToken(null) }),
      now: now ?? (() => new Date()),
      getToken,
      clearToken: () => setToken(null),
      setToken,
    };
  }, [fetchImpl, now, queryClient]);

  const router = useMemo(
    () => (initialEntries ? createMemoryRouter(routes, { initialEntries }) : createBrowserRouter(routes)),
    [initialEntries],
  );
  // The script in the head has done this before the first paint. Where it could not run, the page catches up here.
  useEffect(applyStoredTheme, []);
  useEffect(() => {
    if (!onLocation) return;
    return router.subscribe((state) => onLocation(`${state.location.pathname}${state.location.search}`));
  }, [router, onLocation]);
  useEffect(() => onHistory?.((delta) => void router.navigate(delta)), [router, onHistory]);

  return (
    <AppContext value={services}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          {token === null ? <TokenScreen onToken={services.setToken} /> : <RouterProvider router={router} />}
        </ToastProvider>
      </QueryClientProvider>
    </AppContext>
  );
}
