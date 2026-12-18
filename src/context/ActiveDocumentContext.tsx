import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  clearAllLocalData,
  clearSessionDraft,
  loadSessionDraft,
  saveSessionDraft,
} from "../lib/storage";

export interface ActiveDocument {
  name: string;
  buffer: ArrayBuffer;
  pageCount?: number;
  lastTool?: string;
}

export interface ActiveDocumentContextValue {
  activeDoc: ActiveDocument | null;
  setActiveDocument: (doc: ActiveDocument) => void;
  clearActiveDocument: () => void;
  clearAllAndExit: () => Promise<void>;
  currentPath: string;
  navigate: (path: string) => void;
}

const ActiveDocumentContext = createContext<ActiveDocumentContextValue | null>(
  null,
);

function normalizePath(path: string): string {
  if (!path || path === "/") {
    return "/";
  }
  return path.startsWith("/") ? path : `/${path}`;
}

export function ActiveDocumentProvider({ children }: { children: ReactNode }) {
  const [activeDoc, setActiveDocState] = useState<ActiveDocument | null>(null);
  const [currentPath, setCurrentPath] = useState<string>(() =>
    normalizePath(window.location.pathname),
  );
  const hasUserUpdatedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    loadSessionDraft()
      .then((draft) => {
        if (cancelled || !draft || hasUserUpdatedRef.current) {
          return;
        }
        setActiveDocState({
          name: draft.filename,
          buffer: draft.buffer,
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
    };
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  const navigate = useCallback((path: string) => {
    const target = normalizePath(path);
    if (window.location.pathname !== target) {
      window.history.pushState(null, "", target);
    }
    setCurrentPath(target);
    window.scrollTo({ top: 0 });
  }, []);

  const setActiveDocument = useCallback((doc: ActiveDocument) => {
    hasUserUpdatedRef.current = true;
    setActiveDocState(doc);
    saveSessionDraft({
      id: "active-session",
      filename: doc.name,
      buffer: doc.buffer,
      updatedAt: Date.now(),
    }).catch(() => {});
  }, []);

  const clearActiveDocument = useCallback(() => {
    hasUserUpdatedRef.current = true;
    setActiveDocState(null);
    clearSessionDraft().catch(() => {});
  }, []);

  const clearAllAndExit = useCallback(async () => {
    hasUserUpdatedRef.current = true;
    await clearAllLocalData();
    setActiveDocState(null);
    navigate("/");
  }, [navigate]);

  const value = useMemo<ActiveDocumentContextValue>(
    () => ({
      activeDoc,
      setActiveDocument,
      clearActiveDocument,
      clearAllAndExit,
      currentPath,
      navigate,
    }),
    [
      activeDoc,
      setActiveDocument,
      clearActiveDocument,
      clearAllAndExit,
      currentPath,
      navigate,
    ],
  );

  return (
    <ActiveDocumentContext.Provider value={value}>
      {children}
    </ActiveDocumentContext.Provider>
  );
}

export function useActiveDocument(): ActiveDocumentContextValue {
  const ctx = useContext(ActiveDocumentContext);
  if (!ctx) {
    throw new Error(
      "useActiveDocument harus digunakan di dalam ActiveDocumentProvider.",
    );
  }
  return ctx;
}
