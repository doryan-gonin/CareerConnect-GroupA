import { useLayoutEffect, type RefObject } from "react";

const entryKey = "careerConnectRouteEntry";

export function currentRouteEntry(): string {
  const entry = history.state?.[entryKey];
  return typeof entry === "string" ? entry : createRouteEntry();
}

export function createRouteEntry(path?: string, push = false): string {
  const entry = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  const state = { ...history.state, [entryKey]: entry };
  if (push) history.pushState(state, "", path);
  else history.replaceState(state, "", path);
  return entry;
}

export type RouteScroll =
  | { kind: "keep" }
  | { kind: "top"; fadeIn?: boolean }
  | { kind: "restore"; top: number; fadeIn?: boolean };

const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

export function useRouteScroll(
  path: string,
  scroll: RouteScroll,
  main: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    if (scroll.kind === "keep" || !main.current) return;
    const element = main.current;
    const top = scroll.kind === "restore" ? scroll.top : 0;
    const scrollTo = (y: number) => window.scrollTo({ top: y, behavior: "instant" });
    const maxScroll = () => {
      const root = document.documentElement;
      return root.scrollHeight - root.clientHeight;
    };

    if (top <= maxScroll()) {
      if (window.scrollY !== top) scrollTo(top);
    } else {
      // A destination can initially be shorter while its data is loading. Keep
      // the pending position off the layout, and yield to any user interaction.
      scrollTo(0);
      const events = new AbortController();
      const options = { capture: true, passive: true, signal: events.signal };
      const observer = new ResizeObserver(() => {
        if (window.scrollY !== 0) stop();
        else if (top <= maxScroll()) {
          stop();
          scrollTo(top);
        }
      });
      // A short or failed destination may never reach this offset. Don't
      // let an unrelated, much later layout change trigger a restoration.
      const timeout = window.setTimeout(stop, 4000);
      function stop() {
        observer.disconnect();
        window.clearTimeout(timeout);
        events.abort();
      }
      window.addEventListener("wheel", stop, options);
      window.addEventListener("touchstart", stop, options);
      window.addEventListener("pointerdown", stop, options);
      window.addEventListener(
        "keydown",
        (event) => {
          if (scrollKeys.has(event.key) || event.key === "Tab") stop();
        },
        options,
      );
      window.addEventListener(
        "scroll",
        () => {
          if (window.scrollY !== 0) stop();
        },
        options,
      );
      observer.observe(element);
      observer.observe(document.documentElement);
      return stop;
    }

    if (scroll.kind === "top" && document.activeElement === document.body) {
      element.focus({ preventScroll: true });
    }
    if (scroll.fadeIn) {
      const animation = element.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 160,
        easing: "ease-out",
      });
      return () => animation.cancel();
    }
  }, [path, scroll, main]);
}
