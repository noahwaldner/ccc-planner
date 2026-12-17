import { useEffect, useState } from "react";

/** Tiny pushState router: "/", "/team", "/admin" and "/invite/CODE". */
export function navigate(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function usePathname() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return path;
}

export async function copyToClipboard(text: string) {
  await navigator.clipboard.writeText(text);
}

export function loginLink(code: string) {
  return `${window.location.origin}/invite/${code.match(/.{1,4}/g)?.join("-") ?? code}`;
}
