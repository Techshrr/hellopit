"use client";

import { useEffect } from "react";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function KeyboardShortcuts() {
  useEffect(() => {
    let activeIndex = -1;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }

      if (event.key === "/") {
        const searchInput = document.querySelector<HTMLInputElement>("[data-shortcut-search]");
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
        return;
      }

      if (event.key === "r") {
        const replyBox = document.querySelector<HTMLTextAreaElement>("[data-shortcut-reply]");
        if (replyBox) {
          event.preventDefault();
          replyBox.focus();
        }
        return;
      }

      if (event.key === "j" || event.key === "k") {
        const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-topic-row]"));
        if (rows.length === 0) return;

        event.preventDefault();
        for (const row of rows) {
          row.removeAttribute("data-shortcut-active");
        }

        if (event.key === "j") {
          activeIndex = activeIndex < rows.length - 1 ? activeIndex + 1 : 0;
        } else {
          activeIndex = activeIndex > 0 ? activeIndex - 1 : rows.length - 1;
        }

        const current = rows[activeIndex];
        if (current) {
          current.setAttribute("data-shortcut-active", "true");
          current.scrollIntoView({ block: "nearest" });
          const primaryLink = current.querySelector<HTMLAnchorElement>("a[href]");
          primaryLink?.focus({ preventScroll: true });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return null;
}
