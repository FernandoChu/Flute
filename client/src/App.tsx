import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Route, Switch, useRoute } from "wouter";
import LoginPage from "./pages/LoginPage";
import LibraryPage, { CollectionPage } from "./pages/LibraryPage";
import ReaderPage from "./pages/ReaderPage";
import SettingsPage from "./pages/SettingsPage";
import VocabularyPage from "./pages/VocabularyPage";
import ReviewPage from "./pages/ReviewPage";
import ChatPage from "./pages/ChatPage";
import ConversationPage from "./pages/ConversationPage";
import ProtectedRoute from "./components/ProtectedRoute";
import BusyBar from "./components/BusyBar";
import NavBar, { TabBar } from "./components/NavBar";
import { useAuth } from "./hooks/useAuth";
import { useHiddenStatusBar } from "./hooks/useHiddenStatusBar";
import { useReaderSettings, type Theme } from "./hooks/useReaderSettings";
import { apiFetch } from "./lib/api";
import { keepInSync } from "./lib/offline/copy";

/** --paper of each theme, for the status bar of phones */
const THEME_COLORS: Record<Theme, string> = {
  paper: "#fcf9f3",
  sepia: "#faeede",
  dark: "#171310",
};

/**
 * Android colors the bar at the bottom of installed apps with the manifest, and
 * not with the page. So there is one for each theme, with the colors above. It
 * uses the one from when Flute was installed, or when the browser updates it.
 */
const MANIFESTS: Record<Theme, string> = {
  paper: "/manifest.webmanifest",
  sepia: "/manifest-sepia.webmanifest",
  dark: "/manifest-dark.webmanifest",
};

/** What to load again after being offline. Not a review that is going on. */
const RELOADED = [
  "chats",
  "chat-status",
  "collections",
  "collection-lesson-comps",
  "dictionaries",
  "languages",
  "lessons",
  "progress-recent",
  "review-count",
  "vocabulary",
  "vocabulary-stats",
];

export default function App() {
  const { isLoggedIn, username } = useAuth();
  const { settings } = useReaderSettings();
  const [readingTools, setReadingTools] = useState<HTMLElement | null>(null);
  const [isReading] = useRoute("/reader/:lessonId");
  const [isChatting] = useRoute("/chat/:chatId");
  useHiddenStatusBar(settings.statusBar);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.theme);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", THEME_COLORS[settings.theme]);
    document
      .querySelector('link[rel="manifest"]')
      ?.setAttribute("href", MANIFESTS[settings.theme]);
  }, [settings.theme]);

  // The session may have ended since the last visit. If so, this request fails
  // with a 401, which shows the login page.
  useEffect(() => {
    if (username) apiFetch("/auth/me").catch(() => {});
  }, [username]);

  const queryClient = useQueryClient();
  useEffect(() => {
    if (!username) return;
    return keepInSync(() =>
      queryClient.invalidateQueries({
        predicate: ({ queryKey }) => RELOADED.includes(String(queryKey[0])),
      }),
    );
  }, [username, queryClient]);

  return (
    <div
      className={`min-h-screen ${isLoggedIn ? "pb-[var(--bottom-bar)]" : ""}`}
      style={{ background: "var(--paper)", color: "var(--ink)" }}
    >
      <BusyBar />
      {isLoggedIn && <NavBar readingToolsRef={setReadingTools} />}
      {/* The reader has a bar of its own, and a chat its field to write in */}
      {isLoggedIn && !isReading && !isChatting && <TabBar />}
      <Switch>
        <Route path="/login" component={LoginPage} />
        <Route path="/">
          <ProtectedRoute>
            <LibraryPage />
          </ProtectedRoute>
        </Route>
        <Route path="/vocabulary">
          <ProtectedRoute>
            <VocabularyPage />
          </ProtectedRoute>
        </Route>
        <Route path="/review">
          <ProtectedRoute>
            <ReviewPage />
          </ProtectedRoute>
        </Route>
        <Route path="/chat">
          <ProtectedRoute>
            <ChatPage />
          </ProtectedRoute>
        </Route>
        <Route path="/chat/:chatId">
          {(params) => (
            <ProtectedRoute>
              <ConversationPage key={params.chatId} chatId={params.chatId} />
            </ProtectedRoute>
          )}
        </Route>
        <Route path="/settings">
          <ProtectedRoute>
            <SettingsPage />
          </ProtectedRoute>
        </Route>
        <Route path="/collection/:collectionId">
          {(params) => (
            <ProtectedRoute>
              <CollectionPage
                key={params.collectionId}
                collectionId={params.collectionId}
              />
            </ProtectedRoute>
          )}
        </Route>
        <Route path="/reader/:lessonId">
          {(params) => (
            <ProtectedRoute>
              <ReaderPage
                key={params.lessonId}
                lessonId={params.lessonId}
                toolsSlot={readingTools}
              />
            </ProtectedRoute>
          )}
        </Route>
        <Route>
          <div className="flex items-center justify-center min-h-screen">
            <h1 className="display" style={{ fontSize: 28 }}>
              404 — Not Found
            </h1>
          </div>
        </Route>
      </Switch>
    </div>
  );
}
